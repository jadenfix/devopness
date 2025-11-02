import { describe, expect, it, vi, beforeEach } from 'vitest'
import { AwsCostService } from '../src/services/AwsCostService'

// Mock axios
vi.mock('axios', () => ({
  default: {
    create: vi.fn(() => ({
      post: vi.fn(),
      interceptors: {
        request: { use: vi.fn() },
        response: { use: vi.fn() }
      },
      defaults: {
        baseURL: 'https://api.test.com'
      }
    }))
  }
}))

describe('AwsCostService', () => {
  let service: AwsCostService

  beforeEach(() => {
    service = new AwsCostService({
      region: 'us-east-1',
      max_results: 100,
      timeout: 30000
    })
  })

  describe('initialization', () => {
    it('should create service with default config', () => {
      const defaultService = new AwsCostService()
      expect(defaultService).toBeInstanceOf(AwsCostService)
    })

    it('should create service with custom config', () => {
      expect(service).toBeInstanceOf(AwsCostService)
    })
  })

  describe('getCostAndUsage', () => {
    it('should format request parameters correctly', async () => {
      const mockResponse = {
        data: {
          results_by_time: [
            {
              time_period: {
                start: '2024-01-01T00:00:00Z',
                end: '2024-01-02T00:00:00Z'
              },
              groups: [],
              estimated: false
            }
          ]
        }
      }

      // Mock the post method
      const mockPost = vi.fn().mockResolvedValue(mockResponse)
      ;(service as any).api.post = mockPost

      const params = {
        start_date: '2024-01-01',
        end_date: '2024-01-31',
        granularity: 'DAILY' as const,
        metrics: ['BlendedCost']
      }

      await service.getCostAndUsage(params)

      expect(mockPost).toHaveBeenCalledWith(
        expect.stringContaining('amazonaws.com'),
        expect.objectContaining({
          TimePeriod: {
            Start: '2024-01-01',
            End: '2024-01-31'
          },
          Granularity: 'DAILY',
          Metrics: ['BlendedCost']
        }),
        expect.any(Object)
      )
    })

    it('should handle pagination', async () => {
      const mockResponses = [
        {
          data: {
            results_by_time: [],
            next_page_token: 'token1'
          }
        },
        {
          data: {
            results_by_time: [],
            next_page_token: undefined
          }
        }
      ]

      const mockPost = vi.fn()
        .mockResolvedValueOnce(mockResponses[0])
        .mockResolvedValueOnce(mockResponses[1])
      ;(service as any).api.post = mockPost

      const params = {
        start_date: '2024-01-01',
        end_date: '2024-01-31'
      }

      await service.getCostAndUsage(params)

      expect(mockPost).toHaveBeenCalledTimes(2)
    })

    it('should handle errors gracefully', async () => {
      const mockPost = vi.fn().mockRejectedValue(new Error('API Error'))
      ;(service as any).api.post = mockPost

      const params = {
        start_date: '2024-01-01',
        end_date: '2024-01-31'
      }

      await expect(service.getCostAndUsage(params)).rejects.toThrow('Failed to fetch AWS cost data')
    })
  })

  describe('validateCredentials', () => {
    it('should return valid result on successful API call', async () => {
      const mockResponse = {
        data: {
          results_by_time: [
            {
              time_period: { start: '2024-01-01T00:00:00Z', end: '2024-01-02T00:00:00Z' },
              groups: [],
              estimated: false
            }
          ]
        }
      }

      const mockPost = vi.fn().mockResolvedValue(mockResponse)
      ;(service as any).api.post = mockPost

      const result = await service.validateCredentials()

      expect(result.valid).toBe(true)
      expect(result.permissions).toContain('ce:GetCostAndUsage')
    })

    it('should return invalid result on API error', async () => {
      const mockPost = vi.fn().mockRejectedValue(new Error('Unauthorized'))
      ;(service as any).api.post = mockPost

      const result = await service.validateCredentials()

      expect(result.valid).toBe(false)
      expect(result.errors).toContain('Unauthorized')
    })
  })
})
