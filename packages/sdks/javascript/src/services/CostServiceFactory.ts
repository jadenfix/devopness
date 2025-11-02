/**
 * Factory for creating cost-related services with proper dependency injection
 * Provides a centralized way to configure and instantiate cost services
 */

import { AwsCostService, AwsCostServiceConfig } from './AwsCostService';
import { CostCollectorService, CostCollectorConfig, CostCollectorDependencies } from './CostCollectorService';
import { CostMonitoringService } from './CostMonitoringService';
import { CredentialService } from './CredentialService';

/**
 * Complete cost service configuration
 */
export interface CostServicesConfig {
  awsCostService?: AwsCostServiceConfig;
  costCollector?: CostCollectorConfig;
  logger?: Console;
  metrics?: {
    incrementCounter: (name: string, value?: number, tags?: Record<string, string>) => void;
    recordHistogram: (name: string, value: number, tags?: Record<string, string>) => void;
    recordGauge: (name: string, value: number, tags?: Record<string, string>) => void;
  };
  dataStorage?: {
    storeCostData: (dataPoints: any[]) => Promise<void>;
    getLastCollectionTime?: () => Promise<string | null>;
  };
}

/**
 * Created cost services
 */
export interface CostServices {
  awsCostService: AwsCostService;
  costCollectorService: CostCollectorService;
  costMonitoringService: CostMonitoringService;
}

/**
 * Factory class for creating cost services
 */
export class CostServiceFactory {
  /**
   * Create all cost services with shared configuration
   * @param credentialService Shared credential service
   * @param config Configuration for all services
   * @returns Configured cost services
   */
  static createServices(
    credentialService: CredentialService,
    config: CostServicesConfig = {}
  ): CostServices {
    // Create AWS Cost Service
    const awsCostService = new AwsCostService(config.awsCostService);

    // Set custom logger if provided
    if (config.logger) {
      awsCostService.setLogger(config.logger);
    }

    // Create Cost Collector Service dependencies
    const collectorDependencies: CostCollectorDependencies = {
      awsCostService,
      credentialService,
      logger: config.logger,
      metrics: config.metrics,
      dataStorage: config.dataStorage
    };

    // Create Cost Collector Service
    const costCollectorService = new CostCollectorService(
      collectorDependencies,
      config.costCollector
    );

    // Create Cost Monitoring Service
    const costMonitoringService = new CostMonitoringService();

    return {
      awsCostService,
      costCollectorService,
      costMonitoringService
    };
  }

  /**
   * Create services with default configuration for development
   * @param credentialService Credential service
   * @returns Cost services with development defaults
   */
  static createDevelopmentServices(credentialService: CredentialService): CostServices {
    const devConfig: CostServicesConfig = {
      awsCostService: {
        region: 'us-east-1',
        maxRetries: 2,
        timeout: 15000,
        circuitBreaker: {
          failureThreshold: 3,
          recoveryTimeout: 30000
        }
      },
      costCollector: {
        defaultLookbackDays: 30,
      maxConcurrentJobs: 2,
        jobTimeoutMs: 120000, // 2 minutes for development
        retryAttempts: 2,
        enableMetrics: false
      },
      logger: console
    };

    return this.createServices(credentialService, devConfig);
  }

  /**
   * Create services with production-optimized configuration
   * @param credentialService Credential service
   * @returns Cost services with production defaults
   */
  static createProductionServices(credentialService: CredentialService): CostServices {
    const prodConfig: CostServicesConfig = {
      awsCostService: {
        region: process.env.AWS_REGION || 'us-east-1',
        maxRetries: 3,
        timeout: 30000,
        circuitBreaker: {
          failureThreshold: 5,
          recoveryTimeout: 60000
        }
      },
      costCollector: {
        defaultLookbackDays: 30,
      maxConcurrentJobs: 10,
        jobTimeoutMs: 300000, // 5 minutes
        retryAttempts: 3,
        enableMetrics: true
      },
      logger: {
        ...console,
        debug: process.env.NODE_ENV === 'development' ? console.debug : () => {} // Disable debug in production
      } as Console
    };

    return this.createServices(credentialService, prodConfig);
  }

  /**
   * Validate service configuration
   * @param config Configuration to validate
   * @throws Error if configuration is invalid
   */
  static validateConfig(config: CostServicesConfig): void {
    const errors: string[] = [];

    // Validate AWS Cost Service config
    if (config.awsCostService) {
      const aws = config.awsCostService;

      if (aws.maxRetries && (aws.maxRetries < 1 || aws.maxRetries > 10)) {
        errors.push('awsCostService.maxRetries must be between 1 and 10');
      }

      if (aws.timeout && aws.timeout < 1000) {
        errors.push('awsCostService.timeout must be at least 1000ms');
      }

      if (aws.circuitBreaker) {
        const cb = aws.circuitBreaker;
        if (cb.failureThreshold < 1) {
          errors.push('circuitBreaker.failureThreshold must be at least 1');
        }
        if (cb.recoveryTimeout < 1000) {
          errors.push('circuitBreaker.recoveryTimeout must be at least 1000ms');
        }
      }
    }

    // Validate Cost Collector config
    if (config.costCollector) {
      const collector = config.costCollector;

      if (collector.maxConcurrentJobs && collector.maxConcurrentJobs < 1) {
        errors.push('costCollector.maxConcurrentJobs must be at least 1');
      }

      if (collector.jobTimeoutMs && collector.jobTimeoutMs < 10000) {
        errors.push('costCollector.jobTimeoutMs must be at least 10000ms');
      }

      if (collector.retryAttempts && (collector.retryAttempts < 1 || collector.retryAttempts > 5)) {
        errors.push('costCollector.retryAttempts must be between 1 and 5');
      }
    }

    if (errors.length > 0) {
      throw new Error(`Invalid cost service configuration: ${errors.join(', ')}`);
    }
  }
}

/**
 * Singleton instance for default cost services
 * Use with caution - prefer dependency injection for testability
 */
let defaultServices: CostServices | null = null;

/**
 * Get default cost services instance (singleton)
 * @param credentialService Credential service
 * @param config Optional configuration
 * @returns Default cost services instance
 */
export function getDefaultCostServices(
  credentialService: CredentialService,
  config?: CostServicesConfig
): CostServices {
  if (!defaultServices) {
    defaultServices = CostServiceFactory.createServices(credentialService, config);
  }
  return defaultServices;
}

/**
 * Reset default services instance (primarily for testing)
 */
export function resetDefaultCostServices(): void {
  defaultServices = null;
}

/**
 * Utility function to create a cost collection job
 * @param params Job parameters
 * @returns CostCollectionJob
 */
export function createCostCollectionJob(params: {
  credentialId: string;
  organizationId?: string;
  projectIds?: string[];
  frequency?: 'hourly' | 'daily' | 'weekly';
  lookbackDays?: number;
  granularity?: 'HOURLY' | 'DAILY';
}): import('./CostCollectorService').CostCollectionJob {
  const now = new Date();

  return {
    id: `cost-job-${now.getTime()}-${Math.random().toString(36).substr(2, 9)}`,
    credentialId: params.credentialId,
    scope: {
      organizationId: params.organizationId,
      projectIds: params.projectIds
    },
    schedule: {
      frequency: params.frequency || 'daily',
      startDate: now.toISOString().split('T')[0]
    },
    params: {
      lookbackDays: params.lookbackDays || 30,
      granularity: params.granularity || 'DAILY',
      includeForecast: false
    },
    status: 'pending'
  };
}
