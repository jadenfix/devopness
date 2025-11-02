import { AwsCostService, GetCostAndUsageParams, CostAndUsageResult } from './AwsCostService';
import { CredentialService } from './CredentialService';

/**
 * Dependencies for CostCollectorService
 */
export interface CostCollectorDependencies {
  awsCostService: AwsCostService;
  credentialService: CredentialService;
  logger?: Console;
  dataStorage?: DataStorageInterface;
  metrics?: MetricsInterface;
}

/**
 * Data storage interface for cost data persistence
 */
export interface DataStorageInterface {
  storeCostData(dataPoints: CostDataPoint[]): Promise<void>;
  getLastCollectionTime?(): Promise<string | null>;
}

/**
 * Metrics collection interface
 */
export interface MetricsInterface {
  incrementCounter(name: string, value?: number, tags?: Record<string, string>): void;
  recordHistogram(name: string, value: number, tags?: Record<string, string>): void;
  recordGauge(name: string, value: number, tags?: Record<string, string>): void;
}

/**
 * Cost collection errors
 */
export class CostCollectionError extends Error {
  constructor(
    message: string,
    public code: string,
    public jobId?: string,
    public cause?: Error
  ) {
    super(message);
    this.name = 'CostCollectionError';
  }
}

/**
 * Cost collection job configuration with enhanced validation
 */
export interface CostCollectionJob {
  /** Unique job identifier */
  id: string;
  /** Target credential ID for AWS access */
  credentialId: string;
  /** Organizations/Projects to collect costs for */
  scope: {
    organizationId?: string;
    projectIds?: string[];
  };
  /** Collection schedule configuration */
  schedule: {
    frequency: 'hourly' | 'daily' | 'weekly';
    startDate: string;
    endDate?: string;
  };
  /** Collection parameters */
  params: {
    lookbackDays: number;
    granularity: 'HOURLY' | 'DAILY';
    includeForecast: boolean;
  };
  /** Job status */
  status: 'pending' | 'running' | 'completed' | 'failed';
  /** Last execution timestamp */
  lastRun?: string;
  /** Error message if failed */
  error?: string;
}

/**
 * Cost data point for storage
 */
export interface CostDataPoint {
  timestamp: string;
  providerCode: string;
  resourceId?: string;
  resourceType?: string;
  region?: string;
  availabilityZone?: string;
  devopnessProjectId?: string;
  devopnessEnvironmentId?: string;
  devopnessOrganizationId?: string;
  costAmount: number;
  costCurrency: string;
  tags?: Record<string, string>;
  metadata?: Record<string, any>;
}

/**
 * Cost collection result
 */
export interface CostCollectionResult {
  jobId: string;
  credentialId: string;
  startTime: string;
  endTime: string;
  dataPoints: CostDataPoint[];
  errors: string[];
  success: boolean;
}

/**
 * Configuration for CostCollectorService
 */
export interface CostCollectorConfig {
  defaultLookbackDays: number;
  maxConcurrentJobs: number;
  jobTimeoutMs: number;
  retryAttempts: number;
  enableMetrics: boolean;
}

/**
 * Service for collecting and processing cost data from cloud providers
 * Enhanced with dependency injection, robust error handling, and modular design
 */
export class CostCollectorService {
  private config: CostCollectorConfig;
  private dependencies: CostCollectorDependencies;
  private activeJobs: Map<string, AbortController> = new Map();

  constructor(
    dependencies: CostCollectorDependencies,
    config: Partial<CostCollectorConfig> = {}
  ) {
    this.dependencies = {
      logger: console,
      ...dependencies
    };

    this.config = {
      defaultLookbackDays: 30,
      maxConcurrentJobs: 5,
      jobTimeoutMs: 300000, // 5 minutes
      retryAttempts: 3,
      enableMetrics: true,
      ...config
    };
  }

  /**
   * Execute a cost collection job with enhanced error handling and monitoring
   * @param job Cost collection job configuration
   * @returns Promise resolving to collection result
   */
  async executeJob(job: CostCollectionJob): Promise<CostCollectionResult> {
    const startTime = Date.now();
    const abortController = new AbortController();

    // Check concurrent job limits
    if (this.activeJobs.size >= this.config.maxConcurrentJobs) {
      throw new CostCollectionError(
        `Maximum concurrent jobs (${this.config.maxConcurrentJobs}) exceeded`,
        'CONCURRENT_JOB_LIMIT_EXCEEDED',
        job.id
      );
    }

    this.activeJobs.set(job.id, abortController);

    const result: CostCollectionResult = {
      jobId: job.id,
      credentialId: job.credentialId,
      startTime: new Date(startTime).toISOString(),
      endTime: '',
      dataPoints: [],
      errors: [],
      success: false
    };

    try {
      this.dependencies.logger?.info(`Starting cost collection job: ${job.id}`);

      if (this.config.enableMetrics && this.dependencies.metrics) {
        this.dependencies.metrics.incrementCounter('cost_collection_jobs_started', 1, {
          job_id: job.id,
          credential_id: job.credentialId
        });
      }

      // Validate job configuration
      this.validateJob(job);

      // Set up timeout
      const timeoutPromise = new Promise<never>((_, reject) => {
        setTimeout(() => {
          reject(new CostCollectionError(
            `Job timeout after ${this.config.jobTimeoutMs}ms`,
            'JOB_TIMEOUT',
            job.id
          ));
        }, this.config.jobTimeoutMs);
      });

      // Execute job with timeout
      const jobPromise = this.executeJobInternal(job, abortController.signal);
      const jobResult = await Promise.race([jobPromise, timeoutPromise]);

      result.dataPoints = jobResult.dataPoints;
      result.success = true;

      this.dependencies.logger?.info(`Cost collection job ${job.id} completed successfully with ${result.dataPoints.length} data points`);

      if (this.config.enableMetrics && this.dependencies.metrics) {
        this.dependencies.metrics.incrementCounter('cost_collection_jobs_completed', 1, {
          job_id: job.id,
          data_points_count: result.dataPoints.length.toString()
        });
        this.dependencies.metrics.recordHistogram('cost_collection_duration', Date.now() - startTime, {
          job_id: job.id
        });
      }

    } catch (error: any) {
      const collectionError = error instanceof CostCollectionError
        ? error
        : new CostCollectionError(
            `Cost collection failed: ${error.message}`,
            'COLLECTION_FAILED',
            job.id,
            error
          );

      result.errors.push(collectionError.message);
      this.dependencies.logger?.error(`Cost collection job ${job.id} failed:`, collectionError);

      if (this.config.enableMetrics && this.dependencies.metrics) {
        this.dependencies.metrics.incrementCounter('cost_collection_jobs_failed', 1, {
          job_id: job.id,
          error_code: collectionError.code
        });
      }

      throw collectionError;
    } finally {
      result.endTime = new Date().toISOString();
      this.activeJobs.delete(job.id);
    }

    return result;
  }

  /**
   * Validate job configuration
   */
  private validateJob(job: CostCollectionJob): void {
    if (!job.id || typeof job.id !== 'string') {
      throw new CostCollectionError('Job ID is required and must be a string', 'INVALID_JOB_CONFIG', job.id);
    }

    if (!job.credentialId || typeof job.credentialId !== 'string') {
      throw new CostCollectionError('Credential ID is required and must be a string', 'INVALID_JOB_CONFIG', job.id);
    }

    if (!job.scope || (!job.scope.organizationId && (!job.scope.projectIds || job.scope.projectIds.length === 0))) {
      throw new CostCollectionError('Job must specify either organizationId or projectIds', 'INVALID_JOB_CONFIG', job.id);
    }

    if (job.params.lookbackDays < 1 || job.params.lookbackDays > 365) {
      throw new CostCollectionError('lookbackDays must be between 1 and 365', 'INVALID_JOB_CONFIG', job.id);
    }
  }

  /**
   * Internal job execution logic
   */
  private async executeJobInternal(job: CostCollectionJob, signal: AbortSignal): Promise<{ dataPoints: CostDataPoint[] }> {
    // Check for abort signal
    if (signal.aborted) {
      throw new CostCollectionError('Job was aborted', 'JOB_ABORTED', job.id);
    }

    // Validate credential access
    const credential = await this.validateCredential(job.credentialId, job.id);
    if (!credential) {
      throw new CostCollectionError(
        `Invalid or inaccessible credential: ${job.credentialId}`,
        'INVALID_CREDENTIAL',
        job.id
      );
    }

    // Calculate date range
    const endDate = new Date();
    const startDate = new Date();
    startDate.setDate(endDate.getDate() - job.params.lookbackDays);

    // Collect cost data with retry logic
    const costData = await this.collectAwsCostDataWithRetry(
      job.credentialId,
      startDate,
      endDate,
      job.params.granularity,
      job.id,
      signal
    );

    // Transform data
    const dataPoints = this.transformCostData(costData, job);

    // Store data points
    if (this.dependencies.dataStorage) {
      await this.dependencies.dataStorage.storeCostData(dataPoints);
    } else {
      // Fallback: log data (in real implementation, this would be a database call)
      this.dependencies.logger?.info(`Storing ${dataPoints.length} cost data points for job ${job.id}`);
    }

    return { dataPoints };
  }

  /**
   * Validate credential access and permissions
   * @param credentialId Credential identifier
   * @param jobId Job identifier for error context
   * @returns Promise resolving to credential validation result
   */
  private async validateCredential(credentialId: string, jobId?: string): Promise<any> {
    try {
      this.dependencies.logger?.debug(`Validating credential ${credentialId} for job ${jobId}`);
      const credential = { id: credentialId, valid: true }; // Mock implementation - would validate actual credential
      return credential;
    } catch (error: any) {
      this.dependencies.logger?.error(`Failed to validate credential ${credentialId} for job ${jobId}:`, error);
      throw new CostCollectionError(
        `Credential validation failed: ${error.message}`,
        'CREDENTIAL_VALIDATION_FAILED',
        jobId,
        error
      );
    }
  }

  /**
   * Collect AWS cost data with retry logic and abort signal support
   */
  private async collectAwsCostDataWithRetry(
    credentialId: string,
    startDate: Date,
    endDate: Date,
    granularity: 'HOURLY' | 'DAILY',
    jobId: string,
    signal: AbortSignal
  ): Promise<CostAndUsageResult[]> {
    let lastError: Error;

    for (let attempt = 1; attempt <= this.config.retryAttempts; attempt++) {
      // Check abort signal
      if (signal.aborted) {
        throw new CostCollectionError('Cost data collection was aborted', 'COLLECTION_ABORTED', jobId);
      }

      try {
        this.dependencies.logger?.debug(`Collecting AWS cost data (attempt ${attempt}/${this.config.retryAttempts}) for job ${jobId}`);
        return await this.collectAwsCostData(credentialId, startDate, endDate, granularity, jobId, signal);
      } catch (error: any) {
        lastError = error;

        // Don't retry on certain errors
        if (error instanceof CostCollectionError) {
          if (['INVALID_CREDENTIAL', 'JOB_ABORTED'].includes(error.code)) {
            this.dependencies.logger?.warn(`Non-retryable error on attempt ${attempt}: ${error.message}`);
            throw error;
          }
        }

        if (attempt < this.config.retryAttempts) {
          const delay = Math.min(1000 * Math.pow(2, attempt - 1), 30000); // Exponential backoff, max 30s
          this.dependencies.logger?.warn(`Attempt ${attempt} failed, retrying in ${delay}ms: ${error.message}`);
          await new Promise(resolve => setTimeout(resolve, delay));
        } else {
          this.dependencies.logger?.error(`All ${this.config.retryAttempts} attempts failed for job ${jobId}: ${error.message}`);
        }
      }
    }

    throw lastError!;
  }

  /**
   * Collect cost data from AWS Cost Explorer with signal support
   * @param credentialId AWS credential identifier
   * @param startDate Start date for collection
   * @param endDate End date for collection
   * @param granularity Data granularity
   * @param jobId Job identifier for context
   * @param signal Abort signal for cancellation
   * @returns Promise resolving to raw cost data
   */
  private async collectAwsCostData(
    credentialId: string,
    startDate: Date,
    endDate: Date,
    granularity: 'HOURLY' | 'DAILY',
    jobId: string,
    signal: AbortSignal
  ): Promise<CostAndUsageResult[]> {
    const results: CostAndUsageResult[] = [];

    const params: GetCostAndUsageParams = {
      start_date: startDate.toISOString().split('T')[0],
      end_date: endDate.toISOString().split('T')[0],
      granularity,
      metrics: ['BlendedCost', 'UnblendedCost', 'NetUnblendedCost'],
      group_by: [
        { type: 'DIMENSION', key: 'SERVICE' },
        { type: 'DIMENSION', key: 'AZ' },
        { type: 'DIMENSION', key: 'INSTANCE_TYPE' }
      ]
    };

    try {
      this.dependencies.logger?.info(`Starting AWS cost data collection for job ${jobId}: ${params.start_date} to ${params.end_date}`);

      // Note: In a real implementation, this would use the credential to authenticate
      // with AWS Cost Explorer API through a backend service
      let result = await this.dependencies.awsCostService.getCostAndUsage(params);

      // Check abort signal after API call
      if (signal.aborted) {
        throw new CostCollectionError('Cost data collection was aborted', 'COLLECTION_ABORTED', jobId);
      }

      results.push(result);
      let pageCount = 1;

      // Handle pagination
      while (result.next_page_token) {
        if (signal.aborted) {
          throw new CostCollectionError('Cost data collection was aborted during pagination', 'COLLECTION_ABORTED', jobId);
        }

        this.dependencies.logger?.debug(`Fetching page ${++pageCount} for job ${jobId}`);
        params.next_page_token = result.next_page_token;
        result = await this.dependencies.awsCostService.getCostAndUsage(params);
        results.push(result);
      }

      this.dependencies.logger?.info(`Collected ${results.length} pages of cost data for job ${jobId}`);

    } catch (error: any) {
      this.dependencies.logger?.error(`Failed to collect AWS cost data for job ${jobId}:`, error);

      if (error instanceof CostCollectionError) {
        throw error;
      }

      throw new CostCollectionError(
        `AWS cost data collection failed: ${error.message}`,
        'AWS_COLLECTION_FAILED',
        jobId,
        error
      );
    }

    return results;
  }

  /**
   * Transform raw AWS cost data into standardized cost data points
   * @param costResults Raw cost data from AWS
   * @param job Collection job configuration
   * @returns Array of standardized cost data points
   */
  private transformCostData(
    costResults: CostAndUsageResult[],
    job: CostCollectionJob
  ): CostDataPoint[] {
    const dataPoints: CostDataPoint[] = [];

    for (const result of costResults) {
      for (const timePeriod of result.results_by_time) {
        const periodStart = new Date(timePeriod.time_period.start);
        const periodEnd = new Date(timePeriod.time_period.end);

        // Process groups (if any)
        if (timePeriod.groups && timePeriod.groups.length > 0) {
          for (const group of timePeriod.groups) {
            for (const [metricName, metricData] of Object.entries(group.metrics)) {
              const dataPoint: CostDataPoint = {
                timestamp: periodStart.toISOString(),
                providerCode: 'aws',
                costAmount: parseFloat(metricData.amount),
                costCurrency: metricData.unit === 'USD' ? 'USD' : metricData.unit,
                devopnessOrganizationId: job.scope.organizationId,
                tags: this.parseGroupKeys(group.keys),
                metadata: {
                  metric_name: metricName,
                  time_period_start: timePeriod.time_period.start,
                  time_period_end: timePeriod.time_period.end,
                  estimated: timePeriod.estimated
                }
              };

              dataPoints.push(dataPoint);
            }
          }
        } else {
          // No grouping - single data point for the time period
          const blendedCost = timePeriod.groups?.[0]?.metrics?.['BlendedCost'];
          if (blendedCost) {
            dataPoints.push({
              timestamp: periodStart.toISOString(),
              providerCode: 'aws',
              costAmount: parseFloat(blendedCost.amount),
              costCurrency: blendedCost.unit === 'USD' ? 'USD' : blendedCost.unit,
              devopnessOrganizationId: job.scope.organizationId,
              metadata: {
                time_period_start: timePeriod.time_period.start,
                time_period_end: timePeriod.time_period.end,
                estimated: timePeriod.estimated
              }
            });
          }
        }
      }
    }

    return dataPoints;
  }

  /**
   * Parse AWS Cost Explorer group keys into tags
   * @param keys Group keys from AWS response
   * @returns Parsed tags object
   */
  private parseGroupKeys(keys: string[]): Record<string, string> {
    const tags: Record<string, string> = {};

    // AWS Cost Explorer returns keys in the order of group_by dimensions
    // This is a simplified mapping - would need to match the actual group_by configuration
    keys.forEach((key, index) => {
      switch (index) {
        case 0:
          tags['service'] = key;
          break;
        case 1:
          tags['availability_zone'] = key;
          break;
        case 2:
          tags['instance_type'] = key;
          break;
        default:
          tags[`dimension_${index}`] = key;
      }
    });

    return tags;
  }

  /**
   * Store cost data points (would integrate with database in backend)
   * @param dataPoints Cost data points to store
   * @returns Promise resolving when data is stored
   */
  private async storeCostData(dataPoints: CostDataPoint[]): Promise<void> {
    // This would typically send data to a backend API or directly to database
    // For now, we'll just log the data points
    this.dependencies.logger?.info(`Storing ${dataPoints.length} cost data points`);

    // Example of what the storage API call would look like:
    /*
    await this.api.post('/api/v2/costs/batch', {
      data_points: dataPoints
    });
    */

    // In a real implementation, this would batch insert into TimescaleDB
    // INSERT INTO cost_metrics (time, provider_code, cost_amount, ...)
    // VALUES ... ON CONFLICT DO UPDATE ...
  }

  /**
   * Get collection job status
   * @param jobId Job identifier
   * @returns Promise resolving to job status
   */
  async getJobStatus(jobId: string): Promise<{ job: CostCollectionJob | null; active: boolean }> {
    const active = this.activeJobs.has(jobId);

    this.dependencies.logger?.debug(`Getting status for job ${jobId}: active=${active}`);

    // In a real implementation, this would query job status from persistent storage
    // For now, return active status only
    return {
      job: null, // Would be loaded from storage
      active
    };
  }

  /**
   * Cancel an active job
   * @param jobId Job identifier
   * @returns Promise resolving to cancellation success
   */
  async cancelJob(jobId: string): Promise<boolean> {
    const abortController = this.activeJobs.get(jobId);

    if (abortController) {
      abortController.abort();
      this.activeJobs.delete(jobId);

      this.dependencies.logger?.info(`Cancelled active job: ${jobId}`);

      if (this.config.enableMetrics && this.dependencies.metrics) {
        this.dependencies.metrics.incrementCounter('cost_collection_jobs_cancelled', 1, {
          job_id: jobId
        });
      }

      return true;
    }

    this.dependencies.logger?.warn(`Cannot cancel job ${jobId}: job not found or not active`);
    return false;
  }

  /**
   * Get active job count
   * @returns Number of currently active jobs
   */
  getActiveJobCount(): number {
    return this.activeJobs.size;
  }

  /**
   * Get service health and statistics
   * @returns Service health information
   */
  getHealthStatus(): {
    status: 'healthy' | 'degraded' | 'unhealthy';
    activeJobs: number;
    maxConcurrentJobs: number;
    config: Partial<CostCollectorConfig>;
  } {
    const activeJobs = this.activeJobs.size;
    const utilization = activeJobs / this.config.maxConcurrentJobs;

    let status: 'healthy' | 'degraded' | 'unhealthy' = 'healthy';
    if (utilization >= 0.9) {
      status = 'degraded';
    } else if (utilization >= 1.0) {
      status = 'unhealthy';
    }

    return {
      status,
      activeJobs,
      maxConcurrentJobs: this.config.maxConcurrentJobs,
      config: {
        defaultLookbackDays: this.config.defaultLookbackDays,
        jobTimeoutMs: this.config.jobTimeoutMs,
        retryAttempts: this.config.retryAttempts
      }
    };
  }

  /**
   * Schedule a recurring cost collection job
   * @param job Job configuration
   * @returns Promise resolving to scheduled job ID
   */
  async scheduleJob(job: Omit<CostCollectionJob, 'id' | 'status'>): Promise<string> {
    const jobId = `cost-job-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;

    const fullJob: CostCollectionJob = {
      ...job,
      id: jobId,
      status: 'pending'
    };

    // Validate job before scheduling
    try {
      this.validateJob(fullJob);
    } catch (error: unknown) {
      throw new CostCollectionError(
        `Cannot schedule invalid job: ${error instanceof Error ? error.message : String(error)}`,
        'INVALID_JOB_CONFIG',
        jobId,
        error instanceof Error ? error : new Error(String(error))
      );
    }

    // This would register the job with a job scheduler (e.g., cron, AWS EventBridge)
    this.dependencies.logger?.info(`Scheduled cost collection job: ${jobId} (${fullJob.schedule.frequency})`);

    if (this.config.enableMetrics && this.dependencies.metrics) {
      this.dependencies.metrics.incrementCounter('cost_collection_jobs_scheduled', 1, {
        frequency: fullJob.schedule.frequency,
        credential_id: fullJob.credentialId
      });
    }

    return jobId;
  }

  /**
   * Clean up completed jobs older than specified time
   * @param maxAgeMs Maximum age in milliseconds for completed jobs
   * @returns Promise resolving to number of jobs cleaned up
   */
  async cleanupOldJobs(maxAgeMs: number = 24 * 60 * 60 * 1000): Promise<number> {
    // In a real implementation, this would clean up old job records from persistent storage
    this.dependencies.logger?.info(`Cleanup old jobs (max age: ${maxAgeMs}ms)`);
    return 0;
  }
}
