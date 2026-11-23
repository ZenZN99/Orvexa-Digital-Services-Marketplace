import { beforeEach, describe, expect, it, mock, type Mock } from 'bun:test'
import type { ContextHandler } from 'lykosjs'
import type { AuthenticationUser } from '../../users/schemas/user.schema'
import { OrdersController } from '../orders.controller'
import type { OrdersService } from '../orders.service'

// ───────────────────────── types ─────────────────────────

type HandlerCtx = Parameters<ContextHandler>[0]
type HandlerReply = Parameters<ContextHandler>[1]

interface Tagged {
  type: string
  payload: unknown
}

interface FakeReply {
  OK: Mock<(payload: unknown) => Tagged>
  Created: Mock<(payload: unknown) => Tagged>
  BadRequest: Mock<(payload: unknown) => Tagged>
}

interface FakeOrdersService {
  create: Mock<(userId: string) => Promise<{ success: boolean; message: string; data: unknown }>>
  findAll: Mock<
    (
      page?: number,
      limit?: number,
      offset?: number,
    ) => Promise<{ success: boolean; data: unknown[]; pagination: unknown }>
  >
  findMe: Mock<(clientId: string) => Promise<{ success: boolean; data: unknown[] }>>
  findOne: Mock<(clientId: string, orderId: string) => Promise<{ success: boolean; data: unknown }>>
  delete: Mock<
    (clientId: string, orderId: string) => Promise<{ success: boolean; message: string }>
  >
}

// ───────────────────────── helpers ─────────────────────────

const orderId = 'order-1'

const currentUser = { id: 'user-1' } as unknown as AuthenticationUser

const makeCtx = (options: { params?: { orderId?: string }; query?: URLSearchParams } = {}) => ({
  user: currentUser,
  params: options.params ?? {},
  query: options.query ?? new URLSearchParams(),
})

const tagged = (type: string) => mock((payload: unknown): Tagged => ({ type, payload }))

const asTagged = (result: unknown): Tagged => result as Tagged

const run = (handler: ContextHandler, ctx: ReturnType<typeof makeCtx>, reply: FakeReply) =>
  handler(ctx as unknown as HandlerCtx, reply as unknown as HandlerReply)

const missingIdPayload = { success: false, message: 'Order ID is required' }

// ───────────────────────── tests ─────────────────────────

describe('OrdersController', () => {
  let ordersService: FakeOrdersService
  let reply: FakeReply
  let controller: OrdersController

  beforeEach(() => {
    ordersService = {
      create: mock(async () => ({ success: true, message: 'created', data: null as unknown })),
      findAll: mock(async () => ({
        success: true,
        data: [] as unknown[],
        pagination: {} as unknown,
      })),
      findMe: mock(async () => ({ success: true, data: [] as unknown[] })),
      findOne: mock(async () => ({ success: true, data: null as unknown })),
      delete: mock(async () => ({ success: true, message: 'deleted' })),
    }

    reply = {
      OK: tagged('ok'),
      Created: tagged('created'),
      BadRequest: tagged('bad-request'),
    }

    controller = new OrdersController(ordersService as unknown as OrdersService)
  })

  // ───────────────────────── create ─────────────────────────
  describe('create', () => {
    it('returns 201 with the created order', async () => {
      const data = { id: orderId }
      ordersService.create.mockResolvedValue({
        success: true,
        message: 'Order created successfully',
        data,
      })

      const result = await run(controller.create, makeCtx(), reply)

      expect(ordersService.create).toHaveBeenCalledWith(currentUser.id)
      expect(asTagged(result)).toEqual({
        type: 'created',
        payload: { success: true, message: 'Order created successfully', data },
      })
    })

    it('propagates service exceptions without replying', async () => {
      ordersService.create.mockRejectedValue(new Error('Your cart is empty.'))

      expect(run(controller.create, makeCtx(), reply)).rejects.toThrow('Your cart is empty.')
      expect(reply.Created).not.toHaveBeenCalled()
    })
  })

  // ───────────────────────── findAll ─────────────────────────
  describe('findAll', () => {
    it('passes the request pagination to the service and returns it with the orders', async () => {
      const ctx = makeCtx({ query: new URLSearchParams({ page: '2', limit: '20' }) })
      const data = [{ id: orderId }]
      const pagination = { total: 1, page: 2, limit: 20 }
      ordersService.findAll.mockResolvedValue({ success: true, data, pagination })

      const result = await run(controller.findAll, ctx, reply)

      expect(ordersService.findAll).toHaveBeenCalledWith(2, 20, 20)
      expect(asTagged(result)).toEqual({
        type: 'ok',
        payload: { success: true, data: { orders: data, pagination } },
      })
    })
  })

  // ───────────────────────── findMe ─────────────────────────
  describe('findMe', () => {
    it("returns the current user's orders", async () => {
      const data = [{ id: orderId }]
      ordersService.findMe.mockResolvedValue({ success: true, data })

      const result = await run(controller.findMe, makeCtx(), reply)

      expect(ordersService.findMe).toHaveBeenCalledWith(currentUser.id)
      expect(asTagged(result)).toEqual({
        type: 'ok',
        payload: { success: true, data },
      })
    })
  })

  // ───────────────────────── findOne ─────────────────────────
  describe('findOne', () => {
    it('returns 400 when the order id is missing', async () => {
      const result = await run(controller.findOne, makeCtx(), reply)

      expect(asTagged(result)).toEqual({ type: 'bad-request', payload: missingIdPayload })
      expect(ordersService.findOne).not.toHaveBeenCalled()
    })

    it('returns the order on success', async () => {
      const data = { id: orderId }
      ordersService.findOne.mockResolvedValue({ success: true, data })

      const result = await run(controller.findOne, makeCtx({ params: { orderId } }), reply)

      expect(ordersService.findOne).toHaveBeenCalledWith(currentUser.id, orderId)
      expect(asTagged(result)).toEqual({
        type: 'ok',
        payload: { success: true, data },
      })
    })

    it('propagates service exceptions without replying', async () => {
      ordersService.findOne.mockRejectedValue(new Error('Order not found'))

      expect(run(controller.findOne, makeCtx({ params: { orderId } }), reply)).rejects.toThrow(
        'Order not found',
      )
      expect(reply.OK).not.toHaveBeenCalled()
    })
  })

  // ───────────────────────── delete ─────────────────────────
  describe('delete', () => {
    it('returns 400 when the order id is missing', async () => {
      const result = await run(controller.delete, makeCtx(), reply)

      expect(asTagged(result)).toEqual({ type: 'bad-request', payload: missingIdPayload })
      expect(ordersService.delete).not.toHaveBeenCalled()
    })

    it('returns 200 after deleting the order', async () => {
      ordersService.delete.mockResolvedValue({
        success: true,
        message: 'Order deleted successfully',
      })

      const result = await run(controller.delete, makeCtx({ params: { orderId } }), reply)

      expect(ordersService.delete).toHaveBeenCalledWith(currentUser.id, orderId)
      expect(asTagged(result)).toEqual({
        type: 'ok',
        payload: { success: true, message: 'Order deleted successfully' },
      })
    })

    it('propagates service exceptions without replying', async () => {
      ordersService.delete.mockRejectedValue(
        new Error('Only orders awaiting payment can be deleted.'),
      )

      expect(run(controller.delete, makeCtx({ params: { orderId } }), reply)).rejects.toThrow(
        'Only orders awaiting payment can be deleted.',
      )
      expect(reply.OK).not.toHaveBeenCalled()
    })
  })
})
