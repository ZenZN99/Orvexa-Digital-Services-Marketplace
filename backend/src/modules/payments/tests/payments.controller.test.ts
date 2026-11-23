import { afterEach, beforeEach, describe, expect, it, mock, spyOn, type Mock } from 'bun:test'
import { Validator, type ContextHandler } from 'lykosjs'
import type { AuthenticationUser } from '../../users/schemas/user.schema'
import { PaymentsController } from '../payments.controller'
import type { PaymentsService } from '../payments.service'
import { RechargeBalanceRule } from '../rules/recharge-balance.rule'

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

interface FakePaymentsService {
  pay: Mock<
    (
      userId: string,
      orderId: string,
    ) => Promise<{ success: boolean; message: string; data: unknown }>
  >
  findAll: Mock<
    (
      page?: number,
      limit?: number,
      offset?: number,
    ) => Promise<{ success: boolean; data: unknown[]; pagination: unknown }>
  >
  findMe: Mock<(userId: string) => Promise<{ success: boolean; data: unknown[] }>>
  findOne: Mock<(userId: string, paymentId: string) => Promise<{ success: boolean; data: unknown }>>
  rechargeBalance: Mock<
    (
      userId: string,
      amount: number,
    ) => Promise<{ success: boolean; message: string; data: unknown }>
  >
}

// ───────────────────────── helpers ─────────────────────────

const orderId = 'order-1'
const paymentId = 'payment-1'

const currentUser = { id: 'user-1' } as unknown as AuthenticationUser

const makeCtx = (
  options: {
    params?: { orderId?: string; paymentId?: string }
    query?: URLSearchParams
    body?: unknown
  } = {},
) => {
  const json = mock(async (): Promise<unknown> => options.body)
  const ctx = {
    user: currentUser,
    params: options.params ?? {},
    query: options.query ?? new URLSearchParams(),
    json,
  }
  return { ctx, json }
}

const tagged = (type: string) => mock((payload: unknown): Tagged => ({ type, payload }))

const asTagged = (result: unknown): Tagged => result as Tagged

const run = (handler: ContextHandler, ctx: object, reply: FakeReply) =>
  handler(ctx as unknown as HandlerCtx, reply as unknown as HandlerReply)

const missingOrderIdPayload = { success: false, message: 'Order ID is required' }
const missingPaymentIdPayload = { success: false, message: 'Payment ID is required' }

// ───────────────────────── tests ─────────────────────────

describe('PaymentsController', () => {
  let paymentsService: FakePaymentsService
  let reply: FakeReply
  let controller: PaymentsController
  let validateSpy: Mock<(...args: unknown[]) => unknown>

  beforeEach(() => {
    paymentsService = {
      pay: mock(async () => ({ success: true, message: 'paid', data: null as unknown })),
      findAll: mock(async () => ({
        success: true,
        data: [] as unknown[],
        pagination: {} as unknown,
      })),
      findMe: mock(async () => ({ success: true, data: [] as unknown[] })),
      findOne: mock(async () => ({ success: true, data: null as unknown })),
      rechargeBalance: mock(async () => ({
        success: true,
        message: 'recharged',
        data: null as unknown,
      })),
    }

    reply = {
      OK: tagged('ok'),
      BadRequest: tagged('bad-request'),
    }

    validateSpy = spyOn(Validator, 'validate') as unknown as Mock<(...args: unknown[]) => unknown>
    validateSpy.mockReturnValue({ valid: true })

    controller = new PaymentsController(paymentsService as unknown as PaymentsService)
  })

  afterEach(() => {
    validateSpy.mockRestore()
  })

  // ───────────────────────── pay ─────────────────────────
  describe('pay', () => {
    it('returns 400 when the order id is missing', async () => {
      const result = await run(controller.pay, makeCtx().ctx, reply)

      expect(asTagged(result)).toEqual({ type: 'bad-request', payload: missingOrderIdPayload })
      expect(paymentsService.pay).not.toHaveBeenCalled()
    })

    it('returns 200 with the payment on success', async () => {
      const data = { id: paymentId }
      paymentsService.pay.mockResolvedValue({
        success: true,
        message: 'Payment completed successfully',
        data,
      })

      const result = await run(controller.pay, makeCtx({ params: { orderId } }).ctx, reply)

      expect(paymentsService.pay).toHaveBeenCalledWith(currentUser.id, orderId)
      expect(asTagged(result)).toEqual({
        type: 'ok',
        payload: { success: true, message: 'Payment completed successfully', data },
      })
    })

    it('propagates service exceptions without replying', async () => {
      paymentsService.pay.mockRejectedValue(new Error('Failed to payment'))

      expect(run(controller.pay, makeCtx({ params: { orderId } }).ctx, reply)).rejects.toThrow(
        'Failed to payment',
      )
      expect(reply.OK).not.toHaveBeenCalled()
    })
  })

  // ───────────────────────── findAll ─────────────────────────
  describe('findAll', () => {
    it('passes the request pagination to the service and returns it with the payments', async () => {
      const { ctx } = makeCtx({ query: new URLSearchParams({ page: '2', limit: '20' }) })
      const data = [{ id: paymentId }]
      const pagination = { total: 1, page: 2, limit: 20 }
      paymentsService.findAll.mockResolvedValue({ success: true, data, pagination })

      const result = await run(controller.findAll, ctx, reply)

      expect(paymentsService.findAll).toHaveBeenCalledWith(2, 20, 20)
      expect(asTagged(result)).toEqual({
        type: 'ok',
        payload: { success: true, data: { payments: data, pagination } },
      })
    })
  })

  // ───────────────────────── findMe ─────────────────────────
  describe('findMe', () => {
    it("returns the current user's payments", async () => {
      const data = [{ id: paymentId }]
      paymentsService.findMe.mockResolvedValue({ success: true, data })

      const result = await run(controller.findMe, makeCtx().ctx, reply)

      expect(paymentsService.findMe).toHaveBeenCalledWith(currentUser.id)
      expect(asTagged(result)).toEqual({ type: 'ok', payload: { success: true, data } })
    })
  })

  // ───────────────────────── findOne ─────────────────────────
  describe('findOne', () => {
    it('returns 400 when the payment id is missing', async () => {
      const result = await run(controller.findOne, makeCtx().ctx, reply)

      expect(asTagged(result)).toEqual({ type: 'bad-request', payload: missingPaymentIdPayload })
      expect(paymentsService.findOne).not.toHaveBeenCalled()
    })

    it('returns the payment on success', async () => {
      const data = { id: paymentId }
      paymentsService.findOne.mockResolvedValue({ success: true, data })

      const result = await run(controller.findOne, makeCtx({ params: { paymentId } }).ctx, reply)

      expect(paymentsService.findOne).toHaveBeenCalledWith(currentUser.id, paymentId)
      expect(asTagged(result)).toEqual({ type: 'ok', payload: { success: true, data } })
    })

    it('propagates service exceptions without replying', async () => {
      paymentsService.findOne.mockRejectedValue(new Error('Payment not found'))

      expect(
        run(controller.findOne, makeCtx({ params: { paymentId } }).ctx, reply),
      ).rejects.toThrow('Payment not found')
      expect(reply.OK).not.toHaveBeenCalled()
    })
  })

  // ───────────────────────── rechargeBalance ─────────────────────────
  describe('rechargeBalance', () => {
    const body = { amount: 150 }

    it('validates the amount and passes it to the service', async () => {
      const { ctx, json } = makeCtx({ body })

      await run(controller.rechargeBalance, ctx, reply)

      expect(json).toHaveBeenCalledTimes(1)
      expect(validateSpy).toHaveBeenCalledWith({ amount: 150 }, RechargeBalanceRule)
      expect(paymentsService.rechargeBalance).toHaveBeenCalledWith(currentUser.id, 150)
    })

    it('replies with success: false (status 200) and skips the service when validation fails', async () => {
      const errors = [{ field: 'amount', message: 'Amount is invalid' }]
      validateSpy.mockReturnValue({ valid: false, errors })

      const result = await run(controller.rechargeBalance, makeCtx({ body }).ctx, reply)

      expect(paymentsService.rechargeBalance).not.toHaveBeenCalled()
      expect(asTagged(result)).toEqual({
        type: 'ok',
        payload: { success: false, message: 'Validation failed', errors },
      })
    })

    it('returns 200 with the new balance on success', async () => {
      const data = { amount: 150, balance: 650 }
      paymentsService.rechargeBalance.mockResolvedValue({
        success: true,
        message: 'The balance has been successfully topped up.',
        data,
      })

      const result = await run(controller.rechargeBalance, makeCtx({ body }).ctx, reply)

      expect(asTagged(result)).toEqual({
        type: 'ok',
        payload: {
          success: true,
          message: 'The balance has been successfully topped up.',
          data,
        },
      })
    })

    it('propagates service exceptions without replying', async () => {
      paymentsService.rechargeBalance.mockRejectedValue(new Error('Failed to recharge balance'))

      expect(run(controller.rechargeBalance, makeCtx({ body }).ctx, reply)).rejects.toThrow(
        'Failed to recharge balance',
      )
      expect(reply.OK).not.toHaveBeenCalled()
    })

    it.todo('replies with 422 (UnprocessableContent) when validation fails instead of 200')
  })
})
