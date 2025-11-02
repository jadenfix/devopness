import { describe, expect, it, vi, beforeEach } from 'vitest'
import { CostCollectorService } from '../src/services/CostCollectorService'

// Mock dependencies
vi.mock('../src/services/AwsCostService', () => ({
  AwsCostService: vi.fn().mockImplementation(() => ({
    getCostAndUsage: vi.fn()
  }))
}))

vi.mock('../src/services/CredentialService', () => ({
  CredentialService: vi.fn().mockImplementation(() => ({
    getCredential: vi.fn()
  }))
}))

describe('CostCollectorService', () => {
  let service: CostCollectorService
  let mockAwsCostService: any
  let mockCredentialService: any

  beforeEach(() => {
    // Reset mocks
    vi.clearAllMocks()

    // Create service instance
    service = new CostCollectorService()

    // Get mock instances
    mockAwsCostService = (service as any).awsCostService
    mockCredentialService = (service as any).credentialService
  })

  describe('executeJob', () => {
    it('should execute job successfully with valid data', async () => {
      const job = {
        id: 'test-job-1',
        credentialId: 'cred-123',
        scope: { organizationId: 'org-123' },
        schedule: {
          frequency: 'hourly' as const,
          startDate: '2024-01-01',
          endDate: '2024-01-31'
        },
        params: {
          lookbackDays: 7,
          granularity: 'DAILY' as const,
          includeForecast: false
        },
        status: 'pending' as const
      }

      // Mock credential validation
      mockCredentialService.getCredential.mockResolvedValue({
        id: 'cred-123',
        provider: 'aws'
      })

      // Mock AWS cost data
      const mockCostData = [
        {
          results_by_time: [
            {
              time_period: {
                start: '2024-01-15T00:00:00Z',
                end: '2024-01-16T00:00:00Z'
              },
              groups: [
                {
                  keys: ['us-east-1', 't3.medium'],
                  metrics: {
                    BlendedCost: { amount: '25.50', unit: 'USD' }
                  }
                }
              ],
              estimated: false
            }
          ]
        }
      ]

      mockAwsCostService.getCostAndUsage.mockResolvedValue(mockCostData[0])

      // Mock data storage (would be a database call in real implementation)
      const mockStoreData = vi.spyOn(service as any, 'storeCostData').mockResolvedValue(undefined)

      const result = await service.executeJob(job)

      expect(result.success).toBe(true)
      expect(result.dataPoints).toHaveLength(1)
      expect(result.dataPoints[0]).toMatchObject({
        providerCode: 'aws',
        costAmount: 25.50,
        costCurrency: 'USD',
        devopnessOrganizationId: 'org-123'
      })
      expect(mockStoreData).toHaveBeenCalledWith(result.dataPoints)
    })

    it('should handle credential validation failure', async () => {
      const job = {
        id: 'test-job-1',
        credentialId: 'invalid-cred',
        scope: { organizationId: 'org-123' },
        schedule: {
          frequency: 'hourly' as const,
          startDate: '2024-01-01'
        },
        params: {
          lookbackDays: 7,
          granularity: 'DAILY' as const,
          includeForecast: false
        },
        status: 'pending' as const
      }

      mockCredentialService.getCredential.mockResolvedValue(null)

      const result = await service.executeJob(job)

      expect(result.success).toBe(false)
      expect(result.errors).toContain('Invalid or inaccessible credential: invalid-cred')
    })

    it('should handle AWS API errors gracefully', async () => {
      const job = {
        id: 'test-job-1',
        credentialId: 'cred-123',
        scope: { organizationId: 'org-123' },
        schedule: {
          frequency: 'hourly' as const,
          startDate: '2024-01-01'
        },
        params: {
          lookbackDays: 7,
          granularity: 'DAILY' as const,
          includeForecast: false
        },
        status: 'pending' as const
      }

      mockCredentialService.getCredential.mockResolvedValue({
        id: 'cred-123',
        provider: 'aws'
      })

      mockAwsCostService.getCostAndUsage.mockRejectedValue(new Error('AWS API Error'))

      const result = await service.executeJob(job)

      expect(result.success).toBe(false)
      expect(result.errors).toContain('AWS API Error')
    })
  })

  describe('transformCostData', () => {
    it('should transform AWS cost data correctly', () => {
      const mockCostResults = [
        {
          results_by_time: [
            {
              time_period: {
                start: '2024-01-15T00:00:00Z',
                end: '2024-01-16T00:00:00Z'
              },
              groups: [
                {
                  keys: ['us-east-1', 't3.medium'],
                  metrics: {
                    BlendedCost: { amount: '25.50', unit: 'USD' },
                    UnblendedCost: { amount: '23.45', unit: 'USD' }
                  }
                }
              ],
              estimated: false
            }
          ]
        }
      ]

      const job = {
        id: 'test-job',
        credentialId: 'cred-123',
        scope: { organizationId: 'org-123' },
        schedule: { frequency: 'hourly' as const, startDate: '2024-01-01' },
        params: { lookbackDays: 7, granularity: 'DAILY' as const },
        status: 'pending' as const
      }

      const dataPoints = (service as any).transformCostData(mockCostResults, job)

      expect(dataPoints).toHaveLength(1)
      expect(dataPoints[0]).toMatchObject({
        timestamp: '2024-01-15T00:00:00.000Z',
        providerCode: 'aws',
        costAmount: 25.50,
        costCurrency: 'USD',
        devopnessOrganizationId: 'org-123',
        tags: {
          availability_zone: 'us-east-1',
          instance_type: 't3.medium'
        },
        metadata: expect.any(Object)
      })
    })

    it('should handle data without groups', () => {
      const mockCostResults = [
        {
          results_by_time: [
            {
              time_period: {
                start: '2024-01-15T00:00:00Z',
                end: '2024-01-16T00:00:00Z'
              },
              groups: [],
              estimated: false
            }
          ]
        }
      ]

      const job = {
        id: 'test-job',
        credentialId: 'cred-123',
        scope: { organizationId: 'org-123' },
        schedule: { frequency: 'hourly' as const, startDate: '2024-01-01' },
        params: { lookbackDays: 7, granularity: 'DAILY' as const },
        status: 'pending' as const
      }

      const dataPoints = (service as any).transformCostData(mockCostResults, job)

      expect(dataPoints).toHaveLength(0)
    })
  })

  describe('parseGroupKeys', () => {
    it('should parse AWS group keys into tags', () => {
      const keys = ['us-east-1', 't3.medium', 'Linux/UNIX']
      const tags = (service as any).parseGroupKeys(keys)

      expect(tags).toEqual({
        service: 'us-east-1',
        availability_zone: 't3.medium',
        instance_type: 'Linux/UNIX'
      })
    })

    it('should handle fewer keys gracefully', () => {
      const keys = ['us-east-1']
      const tags = (service as any).parseGroupKeys(keys)

      expect(tags).toEqual({
        service: 'us-east-1'
      })
    })
  })
})
