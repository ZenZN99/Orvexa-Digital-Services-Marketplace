import { Queue, Worker, type JobsOptions } from 'bullmq'
import type { ContractsService } from '../contracts.service'
import { redisConfig } from '../../../config/instances/redis-instance'

export class ContractQueue {
  private readonly queue: Queue
  private readonly worker: Worker
  private redisConfig = redisConfig
  constructor(private readonly contractsService: ContractsService) {
    const redis = redisConfig.getClient()

    this.queue = new Queue('contracts', {
      connection: redis,
    })

    this.worker = new Worker(
      'contracts',
      async (job) => {
        switch (job.name) {
          case 'expire-contract':
            return this.contractsService.expireContract(job.data.contractId)

          default:
            throw new Error(`Unknown job: ${job.name}`)
        }
      },
      {
        connection: redis,
        concurrency: 10,
        limiter: {
          max: 20,
          duration: 1000,
        },
      },
    )
  }

  async add(name: string, data: { contractId: string }, options?: JobsOptions) {
    return this.queue.add(name, data, options)
  }

  async close(): Promise<void> {
    await Promise.all([this.queue.close(), this.worker.close()])
  }
}
