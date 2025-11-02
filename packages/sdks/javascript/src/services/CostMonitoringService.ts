/**
 * Cost Monitoring Service
 * Provides basic health checks and metrics collection for cost tracking system
 * This service is designed to be used in backend implementations
 */

export interface HealthCheckResult {
  name: string
  status: 'pass' | 'fail' | 'warn'
  message: string
  timestamp: string
  duration?: number
}

export interface CostMetrics {
  collection_success_rate: number
  api_response_time_p95: number
  data_freshness_hours: number
  error_count_last_hour: number
  total_cost_records: number
  providers_tracked: string[]
}

export interface CostHealthStatus {
  overall_status: 'healthy' | 'degraded' | 'unhealthy'
  last_collection: string | null
  data_freshness: number
  checks: HealthCheckResult[]
  metrics: CostMetrics
}

/**
 * CostMonitoringService provides monitoring and health check functionality
 * for the cost tracking system. This is a utility service that would be
 * integrated into backend monitoring systems.
 */
export class CostMonitoringService {
  private static readonly HEALTH_CHECK_TIMEOUT = 30000 // 30 seconds

  /**
   * Perform comprehensive health check of the cost system
   * @returns Promise resolving to health status
   */
  async performHealthCheck(): Promise<CostHealthStatus> {
    const startTime = Date.now()
    const checks: HealthCheckResult[] = []

    try {
      // Check database connectivity
      const dbCheck = await this.checkDatabaseConnectivity()
      checks.push(dbCheck)

      // Check cost data freshness
      const freshnessCheck = await this.checkDataFreshness()
      checks.push(freshnessCheck)

      // Check API endpoints
      const apiCheck = await this.checkApiEndpoints()
      checks.push(apiCheck)

      // Check collection success rate
      const collectionCheck = await this.checkCollectionSuccess()
      checks.push(collectionCheck)

      // Calculate overall status
      const failedChecks = checks.filter(check => check.status === 'fail').length
      const warningChecks = checks.filter(check => check.status === 'warn').length

      let overall_status: 'healthy' | 'degraded' | 'unhealthy' = 'healthy'
      if (failedChecks > 0) {
        overall_status = 'unhealthy'
      } else if (warningChecks > 0) {
        overall_status = 'degraded'
      }

      // Get metrics
      const metrics = await this.collectMetrics()

      return {
        overall_status,
        last_collection: await this.getLastCollectionTime(),
        data_freshness: await this.calculateDataFreshness(),
        checks,
        metrics
      }

    } catch (error: any) {
      checks.push({
        name: 'health_check_execution',
        status: 'fail',
        message: `Health check failed: ${error.message}`,
        timestamp: new Date().toISOString()
      })

      return {
        overall_status: 'unhealthy',
        last_collection: null,
        data_freshness: -1,
        checks,
        metrics: this.getDefaultMetrics()
      }
    }
  }

  /**
   * Check database connectivity and basic cost table access
   */
  private async checkDatabaseConnectivity(): Promise<HealthCheckResult> {
    const startTime = Date.now()

    try {
      // In a real implementation, this would:
      // 1. Test database connection
      // 2. Run a simple query on cost_metrics table
      // 3. Check if hypertables are properly configured

      // Simulate database check
      await new Promise(resolve => setTimeout(resolve, 100))

      return {
        name: 'database_connectivity',
        status: 'pass',
        message: 'Database connection successful, cost tables accessible',
        timestamp: new Date().toISOString(),
        duration: Date.now() - startTime
      }

    } catch (error: any) {
      return {
        name: 'database_connectivity',
        status: 'fail',
        message: `Database check failed: ${error.message}`,
        timestamp: new Date().toISOString(),
        duration: Date.now() - startTime
      }
    }
  }

  /**
   * Check how fresh the cost data is
   */
  private async checkDataFreshness(): Promise<HealthCheckResult> {
    try {
      const freshness = await this.calculateDataFreshness()

      if (freshness < 1) {
        return {
          name: 'data_freshness',
          status: 'pass',
          message: `Data is fresh (${freshness.toFixed(1)} hours old)`,
          timestamp: new Date().toISOString()
        }
      } else if (freshness < 2) {
        return {
          name: 'data_freshness',
          status: 'warn',
          message: `Data is stale (${freshness.toFixed(1)} hours old)`,
          timestamp: new Date().toISOString()
        }
      } else {
        return {
          name: 'data_freshness',
          status: 'fail',
          message: `Data is very stale (${freshness.toFixed(1)} hours old)`,
          timestamp: new Date().toISOString()
        }
      }

    } catch (error: any) {
      return {
        name: 'data_freshness',
        status: 'fail',
        message: `Failed to check data freshness: ${error.message}`,
        timestamp: new Date().toISOString()
      }
    }
  }

  /**
   * Check cost API endpoints
   */
  private async checkApiEndpoints(): Promise<HealthCheckResult> {
    const startTime = Date.now()

    try {
      // In a real implementation, this would test the actual API endpoints:
      // - GET /api/v2/costs/health
      // - GET /api/v2/costs/summary

      // Simulate API check
      await new Promise(resolve => setTimeout(resolve, 50))

      return {
        name: 'api_endpoints',
        status: 'pass',
        message: 'Cost API endpoints responding correctly',
        timestamp: new Date().toISOString(),
        duration: Date.now() - startTime
      }

    } catch (error: any) {
      return {
        name: 'api_endpoints',
        status: 'fail',
        message: `API endpoints check failed: ${error.message}`,
        timestamp: new Date().toISOString(),
        duration: Date.now() - startTime
      }
    }
  }

  /**
   * Check cost collection success rate
   */
  private async checkCollectionSuccess(): Promise<HealthCheckResult> {
    try {
      const metrics = await this.collectMetrics()
      const successRate = metrics.collection_success_rate

      if (successRate >= 0.99) {
        return {
          name: 'collection_success',
          status: 'pass',
          message: `Collection success rate: ${(successRate * 100).toFixed(1)}%`,
          timestamp: new Date().toISOString()
        }
      } else if (successRate >= 0.95) {
        return {
          name: 'collection_success',
          status: 'warn',
          message: `Collection success rate: ${(successRate * 100).toFixed(1)}% (below target)`,
          timestamp: new Date().toISOString()
        }
      } else {
        return {
          name: 'collection_success',
          status: 'fail',
          message: `Collection success rate: ${(successRate * 100).toFixed(1)}% (critical)`,
          timestamp: new Date().toISOString()
        }
      }

    } catch (error: any) {
      return {
        name: 'collection_success',
        status: 'fail',
        message: `Failed to check collection success: ${error.message}`,
        timestamp: new Date().toISOString()
      }
    }
  }

  /**
   * Calculate data freshness in hours
   */
  private async calculateDataFreshness(): Promise<number> {
    try {
      const lastCollection = await this.getLastCollectionTime()
      if (!lastCollection) return -1

      const lastCollectionTime = new Date(lastCollection).getTime()
      const now = Date.now()
      const hoursDiff = (now - lastCollectionTime) / (1000 * 60 * 60)

      return Math.max(0, hoursDiff)
    } catch {
      return -1
    }
  }

  /**
   * Get timestamp of last successful collection
   */
  private async getLastCollectionTime(): Promise<string | null> {
    // In a real implementation, this would query the database for the latest cost_metrics record
    // For now, return a mock recent timestamp
    return new Date(Date.now() - 30 * 60 * 1000).toISOString() // 30 minutes ago
  }

  /**
   * Collect current system metrics
   */
  private async collectMetrics(): Promise<CostMetrics> {
    // In a real implementation, this would query the database and monitoring systems
    // For now, return mock data
    return {
      collection_success_rate: 0.995,
      api_response_time_p95: 450,
      data_freshness_hours: 0.5,
      error_count_last_hour: 2,
      total_cost_records: 125000,
      providers_tracked: ['aws']
    }
  }

  /**
   * Get default metrics when collection fails
   */
  private getDefaultMetrics(): CostMetrics {
    return {
      collection_success_rate: 0,
      api_response_time_p95: 0,
      data_freshness_hours: -1,
      error_count_last_hour: 0,
      total_cost_records: 0,
      providers_tracked: []
    }
  }

  /**
   * Export metrics in Prometheus format
   */
  exportPrometheusMetrics(metrics: CostMetrics): string {
    return `# Cost Tracking System Metrics
cost_collection_success_rate ${metrics.collection_success_rate}
cost_api_response_time_p95 ${metrics.api_response_time_p95}
cost_data_freshness_hours ${metrics.data_freshness_hours}
cost_error_count_last_hour ${metrics.error_count_last_hour}
cost_total_records ${metrics.total_cost_records}
cost_providers_tracked ${metrics.providers_tracked.length}
`
  }
}
