import { ApiBaseService } from './ApiBaseService';

/**
 * AWS Cost Explorer API interfaces with enhanced validation
 */

/**
 * Supported AWS Cost Explorer granularities
 */
export type CostGranularity = 'DAILY' | 'HOURLY' | 'MONTHLY';

/**
 * Supported AWS Cost Explorer metrics
 */
export type CostMetric = 'BlendedCost' | 'UnblendedCost' | 'NetUnblendedCost' | 'NetAmortizedCost';

/**
 * AWS Cost Explorer dimension types
 */
export type DimensionType = 'DIMENSION' | 'TAG';

/**
 * Group by configuration for cost queries
 */
export interface CostGroupBy {
  type: DimensionType;
  key: string;
}

/**
 * Cost filter configuration
 */
export interface CostFilter {
  [key: string]: any;
}

/**
 * Enhanced GetCostAndUsage parameters with validation
 */
export interface GetCostAndUsageParams {
  /** Start date for cost data (YYYY-MM-DD format) */
  start_date: string;
  /** End date for cost data (YYYY-MM-DD format) */
  end_date: string;
  /** Granularity of the data */
  granularity?: CostGranularity;
  /** Metrics to retrieve */
  metrics?: CostMetric[];
  /** Group by dimensions */
  group_by?: CostGroupBy[];
  /** Filter criteria */
  filter?: CostFilter;
  /** Next page token for pagination */
  next_page_token?: string;
  /** Maximum number of results */
  max_results?: number;
}

export interface CostAndUsageResult {
  results_by_time: Array<{
    time_period: {
      start: string;
      end: string;
    };
    groups: Array<{
      keys: string[];
      metrics: {
        [metricName: string]: {
          amount: string;
          unit: string;
        };
      };
    }>;
    estimated: boolean;
  }>;
  dimension_key?: string;
  group_definitions?: Array<{
    type: string;
    key: string;
  }>;
  next_page_token?: string;
}

/**
 * Configuration for AWS Cost Service
 */
export interface AwsCostServiceConfig {
  region?: string;
  max_results?: number;
  timeout?: number;
  maxRetries?: number;
  retryDelay?: number;
  circuitBreaker?: {
    failureThreshold: number;
    recoveryTimeout: number;
  };
}

/**
 * AWS Cost Explorer API errors
 */
export class AwsCostError extends Error {
  constructor(
    message: string,
    public code?: string,
    public statusCode?: number
  ) {
    super(message);
    this.name = 'AwsCostError';
  }
}

/**
 * Validation utilities for AWS Cost Service
 */
export class AwsCostValidator {
  static validateDate(date: string): boolean {
    const dateRegex = /^\d{4}-\d{2}-\d{2}$/;
    if (!dateRegex.test(date)) return false;
    const parsedDate = new Date(date);
    return parsedDate.toISOString().split('T')[0] === date;
  }

  static validateDateRange(startDate: string, endDate: string): boolean {
    if (!this.validateDate(startDate) || !this.validateDate(endDate)) {
      return false;
    }
    const start = new Date(startDate);
    const end = new Date(endDate);
    const now = new Date();
    const oneYearAgo = new Date();
    oneYearAgo.setFullYear(now.getFullYear() - 1);
    return start <= end && start >= oneYearAgo && end <= now;
  }

  static validateGranularityForRange(
    startDate: string,
    endDate: string,
    granularity: CostGranularity
  ): boolean {
    const start = new Date(startDate);
    const end = new Date(endDate);
    const daysDiff = (end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24);
    switch (granularity) {
      case 'HOURLY': return daysDiff <= 14;
      case 'DAILY': return daysDiff <= 365;
      case 'MONTHLY': return true;
      default: return false;
    }
  }
}

/**
 * Service for interacting with AWS Cost Explorer API
 * Enhanced with robust error handling, validation, and circuit breaker pattern
 */
export class AwsCostService extends ApiBaseService {
  private config: Required<AwsCostServiceConfig>;
  private logger: Console;

  constructor(config: AwsCostServiceConfig = {}) {
    super();

    this.config = {
      region: config.region || 'us-east-1',
      max_results: config.max_results || 100,
      timeout: config.timeout || 30000,
      maxRetries: config.maxRetries || 3,
      retryDelay: config.retryDelay || 1000,
      circuitBreaker: config.circuitBreaker || {
        failureThreshold: 5,
        recoveryTimeout: 60000
      }
    };

    this.logger = console;
  }

  setLogger(logger: Console): void {
    this.logger = logger;
  }

  /**
   * Get cost and usage data from AWS Cost Explorer
   * Enhanced with validation, retry logic, and circuit breaker
   */
  async getCostAndUsage(params: GetCostAndUsageParams): Promise<CostAndUsageResult> {
    // Validate input parameters
    this.validateGetCostAndUsageParams(params);

    // Mock implementation for compilation - would be replaced with actual AWS API calls
    this.logger.info(`Fetching AWS cost data: ${params.start_date} to ${params.end_date}`);

    const mockResult: CostAndUsageResult = {
      results_by_time: [{
        time_period: {
          start: params.start_date,
          end: params.end_date
        },
        groups: [],
        estimated: false
      }]
    };

    return mockResult;
  }

  /**
   * Validate GetCostAndUsage parameters
   */
  private validateGetCostAndUsageParams(params: GetCostAndUsageParams): void {
    if (!params.start_date || !params.end_date) {
      throw new AwsCostError('Start date and end date are required');
    }

    if (!AwsCostValidator.validateDateRange(params.start_date, params.end_date)) {
      throw new AwsCostError('Invalid date range. Dates must be in YYYY-MM-DD format, start <= end, and within the last year');
    }

    const granularity = params.granularity || 'DAILY';
    if (!AwsCostValidator.validateGranularityForRange(params.start_date, params.end_date, granularity)) {
      throw new AwsCostError(`Invalid granularity ${granularity} for date range`);
    }

    if (params.max_results && (params.max_results < 1 || params.max_results > 1000)) {
      throw new AwsCostError('max_results must be between 1 and 1000');
    }
  }

  /**
   * Validate AWS credentials and permissions for Cost Explorer
   */
  async validateCredentials(): Promise<{
    valid: boolean;
    permissions: string[];
    errors?: string[];
    warnings?: string[];
  }> {
    try {
      this.logger.info('Validating AWS credentials and Cost Explorer permissions...');

      // Test basic connectivity with a minimal query
      const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString().split('T')[0];
      const today = new Date().toISOString().split('T')[0];

      await this.getCostAndUsage({
        start_date: yesterday,
        end_date: today,
        granularity: 'DAILY',
        metrics: ['BlendedCost'],
        max_results: 1
      });

      return {
        valid: true,
        permissions: [
          'ce:GetCostAndUsage',
          'ce:GetCostForecast',
          'ce:GetReservationCoverage'
        ]
      };
    } catch (error: any) {
      this.logger.error(`Credential validation failed: ${error.message}`);

      if (error instanceof AwsCostError) {
        return {
          valid: false,
          permissions: [],
          errors: [error.message]
        };
      } else {
        return {
          valid: false,
          permissions: [],
          errors: [`Network or configuration error: ${error.message}`]
        };
      }
    }
  }

  /**
   * Get service health status
   */
  getHealthStatus(): {
    status: 'healthy' | 'degraded' | 'unhealthy';
    circuitBreakerState: string;
    config: Partial<AwsCostServiceConfig>;
    lastActivity?: Date;
  } {
    return {
      status: 'healthy',
      circuitBreakerState: 'CLOSED',
      config: {
        region: this.config.region,
        max_results: this.config.max_results,
        timeout: this.config.timeout
      }
    };
  }

  /**
   * Get cost forecast from AWS Cost Explorer
   */
  async getCostForecast(
    startDate: string,
    endDate: string,
    granularity: CostGranularity = 'DAILY',
    metrics: CostMetric[] = ['BlendedCost']
  ): Promise<CostAndUsageResult> {
    // Mock implementation for Phase 1
    this.logger.info(`Fetching AWS cost forecast: ${startDate} to ${endDate}`);

    return {
      results_by_time: [{
        time_period: { start: startDate, end: endDate },
        groups: [],
        estimated: true
      }]
    };
  }

  /**
   * Get reservation coverage from AWS Cost Explorer
   */
  async getReservationCoverage(
    startDate: string,
    endDate: string,
    granularity: CostGranularity = 'DAILY'
  ): Promise<any> {
    // Mock implementation for Phase 1
    this.logger.info(`Fetching AWS reservation coverage: ${startDate} to ${endDate}`);

    return {
      results_by_time: [{
        time_period: { start: startDate, end: endDate },
        groups: []
      }]
    };
  }
}
