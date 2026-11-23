import { beforeEach, describe, expect, it, mock, type Mock } from 'bun:test'
import type { ContextHandler } from 'lykosjs'
import { ContractsController } from '../contracts.controller'
import type { ContractsService } from '../contracts.service'

// ───────────────────────── types ─────────────────────────

type HandlerCtx = Parameters<ContextHandler>[0]
type HandlerReply = Parameters<ContextHandler>[1]

interface Tagged {
  type: string
  payload: unknown
}

interface FakeReply {
  OK: Mock<(payload: unknown) => Tagged>
  BadRequest: Mock<(payload: unknown) => Tagged>
}

interface ActionResult {
  success: boolean
  message: string
  data: unknown
}

interface FakeContractsService {
  findMe: Mock<(userId: string) => Promise<{ success: boolean; data: unknown }>>
  findAll: Mock<
    (
      page: number,
      limit: number,
      offset: number,
    ) => Promise<{ success: boolean; data: unknown; pagination: unknown }>
  >
  findOne: Mock<
    (userId: string, contractId: string) => Promise<{ success: boolean; data: unknown }>
  >
  expireContract: Mock<(contractId: string) => Promise<unknown>>
  complete: Mock<(userId: string, contractId: string) => Promise<ActionResult>>
  deliver: Mock<(userId: string, contractId: string) => Promise<ActionResult>>
}

// ───────────────────────── helpers ─────────────────────────

const userId = 'user-1'
const contractId = 'contract-1'

const makeCtx = (options: { params?: { contractId?: string }; query?: URLSearchParams } = {}) => ({
  user: { id: userId },
  params: options.params ?? {},
  query: options.query ?? new URLSearchParams(),
})

const tagged = (type: string) => mock((payload: unknown): Tagged => ({ type, payload }))

const asTagged = (result: unknown): Tagged => result as Tagged

const run = (handler: ContextHandler, ctx: ReturnType<typeof makeCtx>, reply: FakeReply) =>
  handler(ctx as unknown as HandlerCtx, reply as unknown as HandlerReply)

const missingIdPayload = {
  success: false,
  message: 'Contract ID is required',
}

// ───────────────────────── tests ─────────────────────────

describe('ContractsController', () => {
  let contractsService: FakeContractsService
  let reply: FakeReply
  let controller: ContractsController

  beforeEach(() => {
    contractsService = {
      findMe: mock(async () => ({ success: true, data: [] as unknown })),
      findAll: mock(async () => ({
        success: true,
        data: [] as unknown,
        pagination: {} as unknown,
      })),
      findOne: mock(async () => ({ success: true, data: null as unknown })),
      expireContract: mock(async () => null as unknown),
      complete: mock(async () => ({ success: true, message: 'done', data: null as unknown })),
      deliver: mock(async () => ({ success: true, message: 'done', data: null as unknown })),
    }

    reply = {
      OK: tagged('ok'),
      BadRequest: tagged('bad-request'),
    }

    controller = new ContractsController(contractsService as unknown as ContractsService)
  })

  // ───────────────────────── findMe ─────────────────────────
  describe('findMe', () => {
    it("returns the current user's contracts", async () => {
      const data = [{ id: 'c1' }]
      contractsService.findMe.mockResolvedValue({ success: true, data })

      const result = await run(controller.findMe, makeCtx(), reply)

      expect(contractsService.findMe).toHaveBeenCalledWith(userId)
      expect(reply.OK).toHaveBeenCalledWith({ success: true, data })
      expect(asTagged(result)).toEqual({
        type: 'ok',
        payload: { success: true, data },
      })
    })

    it('propagates service exceptions', async () => {
      contractsService.findMe.mockRejectedValue(new Error('boom'))

      expect(run(controller.findMe, makeCtx(), reply)).rejects.toThrow('boom')
      expect(reply.OK).not.toHaveBeenCalled()
    })
  })

  // ───────────────────────── findAll ─────────────────────────
  describe('findAll', () => {
    it('passes the request pagination to the service and returns it with the contracts', async () => {
      const ctx = makeCtx({
        query: new URLSearchParams({ page: '2', limit: '20' }),
      })
      const data = [{ id: 'c1' }]
      const pagination = { total: 1, page: 2, limit: 20 }
      contractsService.findAll.mockResolvedValue({ success: true, data, pagination })

      const result = await run(controller.findAll, ctx, reply)

      expect(contractsService.findAll).toHaveBeenCalledWith(2, 20, 20)
      expect(asTagged(result)).toEqual({
        type: 'ok',
        payload: {
          success: true,
          data: { contracts: data, pagination },
        },
      })
    })
  })

  // ───────────────────────── findOne ─────────────────────────
  describe('findOne', () => {
    it('returns 400 when the contract id is missing', async () => {
      const result = await run(controller.findOne, makeCtx(), reply)

      expect(reply.BadRequest).toHaveBeenCalledWith(missingIdPayload)
      expect(asTagged(result)).toEqual({
        type: 'bad-request',
        payload: missingIdPayload,
      })
      expect(contractsService.findOne).not.toHaveBeenCalled()
    })

    it('returns the contract on success', async () => {
      const data = { id: contractId }
      contractsService.findOne.mockResolvedValue({ success: true, data })

      const result = await run(controller.findOne, makeCtx({ params: { contractId } }), reply)

      expect(contractsService.findOne).toHaveBeenCalledWith(userId, contractId)
      expect(asTagged(result)).toEqual({
        type: 'ok',
        payload: { success: true, data },
      })
    })

    it('propagates the service exception when the contract is not found', async () => {
      contractsService.findOne.mockRejectedValue(new Error('Contract not found'))

      expect(run(controller.findOne, makeCtx({ params: { contractId } }), reply)).rejects.toThrow(
        'Contract not found',
      )
      expect(reply.OK).not.toHaveBeenCalled()
    })
  })

  // ───────────────────────── expire ─────────────────────────
  describe('expire', () => {
    it('returns 400 when the contract id is missing', async () => {
      const result = await run(controller.expire, makeCtx(), reply)

      expect(asTagged(result)).toEqual({
        type: 'bad-request',
        payload: missingIdPayload,
      })
      expect(contractsService.expireContract).not.toHaveBeenCalled()
    })

    it('expires the contract and returns it', async () => {
      const contract = { id: contractId, status: 'expired' }
      contractsService.expireContract.mockResolvedValue(contract)

      const result = await run(controller.expire, makeCtx({ params: { contractId } }), reply)

      expect(contractsService.expireContract).toHaveBeenCalledWith(contractId)
      expect(asTagged(result)).toEqual({
        type: 'ok',
        payload: {
          success: true,
          message: 'Contract expired successfully',
          data: contract,
        },
      })
    })

    it('propagates service exceptions', async () => {
      contractsService.expireContract.mockRejectedValue(new Error('Failed to expire contract'))

      expect(run(controller.expire, makeCtx({ params: { contractId } }), reply)).rejects.toThrow(
        'Failed to expire contract',
      )
    })
  })

  // ───────────────────────── complete / deliver ─────────────────────────
  const actions = ['complete', 'deliver'] as const

  for (const name of actions) {
    describe(name, () => {
      it('returns 400 when the contract id is missing', async () => {
        const result = await run(controller[name], makeCtx(), reply)

        expect(asTagged(result)).toEqual({
          type: 'bad-request',
          payload: missingIdPayload,
        })
        expect(contractsService[name]).not.toHaveBeenCalled()
      })

      it('returns the service result on success', async () => {
        const data = { id: contractId }
        contractsService[name].mockResolvedValue({
          success: true,
          message: 'All good',
          data,
        })

        const result = await run(controller[name], makeCtx({ params: { contractId } }), reply)

        expect(contractsService[name]).toHaveBeenCalledWith(userId, contractId)
        expect(asTagged(result)).toEqual({
          type: 'ok',
          payload: { success: true, message: 'All good', data },
        })
      })

      it('propagates service exceptions without replying', async () => {
        contractsService[name].mockRejectedValue(new Error('Invalid state'))

        expect(run(controller[name], makeCtx({ params: { contractId } }), reply)).rejects.toThrow(
          'Invalid state',
        )
        expect(reply.OK).not.toHaveBeenCalled()
        expect(reply.BadRequest).not.toHaveBeenCalled()
      })
    })
  }
})
