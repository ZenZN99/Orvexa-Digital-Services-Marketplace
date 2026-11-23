import { beforeEach, describe, expect, it, mock, type Mock } from 'bun:test'
import type { ContextHandler } from 'lykosjs'
import type { AuthenticationUser } from '../../users/schemas/user.schema'
import { MessagesController } from '../messages.controller'
import type { MessagesService } from '../messages.service'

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

interface FakeMessagesService {
  create: Mock<
    (
      userId: string,
      contractId: string,
      formData: FormData,
    ) => Promise<{ success: boolean; message: string; data: unknown }>
  >
  findAll: Mock<
    (
      page: number,
      limit: number,
      offset: number,
    ) => Promise<{ success: boolean; data: unknown; pagination: unknown }>
  >
  findMe: Mock<(userId: string, contractId: string) => Promise<{ success: boolean; data: unknown }>>
  delete: Mock<
    (
      currentUser: AuthenticationUser,
      messageId: string,
    ) => Promise<{ success: boolean; message: string }>
  >
}

// ───────────────────────── helpers ─────────────────────────

const userId = 'user-1'
const contractId = 'contract-1'
const messageId = 'message-1'

const currentUser = { id: userId } as unknown as AuthenticationUser

const makeCtx = (
  options: {
    params?: { contractId?: string; messageId?: string }
    query?: URLSearchParams
  } = {},
  formData: FormData = new FormData(),
) => {
  const formDataMock = mock(async (): Promise<FormData> => formData)

  const ctx = {
    user: currentUser,
    params: options.params ?? {},
    query: options.query ?? new URLSearchParams(),
    formData: formDataMock,
  }

  return { ctx, formData, formDataMock }
}

const tagged = (type: string) => mock((payload: unknown): Tagged => ({ type, payload }))

const asTagged = (result: unknown): Tagged => result as Tagged

const run = (handler: ContextHandler, ctx: object, reply: FakeReply) =>
  handler(ctx as unknown as HandlerCtx, reply as unknown as HandlerReply)

const missingContractId = { success: false, message: 'Contract ID is required' }
const missingMessageId = { success: false, message: 'Message ID is required' }

// ───────────────────────── tests ─────────────────────────

describe('MessagesController', () => {
  let messagesService: FakeMessagesService
  let reply: FakeReply
  let controller: MessagesController

  beforeEach(() => {
    messagesService = {
      create: mock(async () => ({ success: true, message: 'created', data: null as unknown })),
      findAll: mock(async () => ({
        success: true,
        data: [] as unknown,
        pagination: {} as unknown,
      })),
      findMe: mock(async () => ({ success: true, data: [] as unknown })),
      delete: mock(async () => ({ success: true, message: 'deleted' })),
    }

    reply = {
      OK: tagged('ok'),
      Created: tagged('created'),
      BadRequest: tagged('bad-request'),
    }

    controller = new MessagesController(messagesService as unknown as MessagesService)
  })

  // ───────────────────────── create ─────────────────────────
  describe('create', () => {
    it('returns 400 when the contract id is missing', async () => {
      const { ctx, formDataMock } = makeCtx()

      const result = await run(controller.create, ctx, reply)

      expect(asTagged(result)).toEqual({ type: 'bad-request', payload: missingContractId })
      expect(formDataMock).not.toHaveBeenCalled()
      expect(messagesService.create).not.toHaveBeenCalled()
    })

    it('passes the user, contract id and form data to the service', async () => {
      const formData = new FormData()
      formData.append('content', 'Hello')
      const { ctx } = makeCtx({ params: { contractId } }, formData)

      await run(controller.create, ctx, reply)

      expect(messagesService.create).toHaveBeenCalledWith(userId, contractId, formData)
    })

    it('returns 201 with the created message', async () => {
      const data = { id: messageId }
      messagesService.create.mockResolvedValue({
        success: true,
        message: 'Message created successfully.',
        data,
      })

      const result = await run(controller.create, makeCtx({ params: { contractId } }).ctx, reply)

      expect(reply.Created).toHaveBeenCalledWith({
        success: true,
        message: 'Message created successfully.',
        data,
      })
      expect(asTagged(result)).toEqual({
        type: 'created',
        payload: { success: true, message: 'Message created successfully.', data },
      })
    })

    it('propagates service exceptions without replying', async () => {
      messagesService.create.mockRejectedValue(new Error('Validation failed.'))

      expect(
        run(controller.create, makeCtx({ params: { contractId } }).ctx, reply),
      ).rejects.toThrow('Validation failed.')
      expect(reply.Created).not.toHaveBeenCalled()
    })
  })

  // ───────────────────────── findAll ─────────────────────────
  describe('findAll', () => {
    it('passes the request pagination to the service and returns it with the messages', async () => {
      const { ctx } = makeCtx({
        query: new URLSearchParams({ page: '2', limit: '20' }),
      })
      const data = [{ id: messageId }]
      const pagination = { total: 1, page: 2, limit: 20 }
      messagesService.findAll.mockResolvedValue({ success: true, data, pagination })

      const result = await run(controller.findAll, ctx, reply)

      expect(messagesService.findAll).toHaveBeenCalledWith(2, 20, 20)
      expect(asTagged(result)).toEqual({
        type: 'ok',
        payload: { success: true, data: { messages: data, pagination } },
      })
    })
  })

  // ───────────────────────── findMe ─────────────────────────
  describe('findMe', () => {
    it('returns 400 when the contract id is missing', async () => {
      const result = await run(controller.findMe, makeCtx().ctx, reply)

      expect(asTagged(result)).toEqual({ type: 'bad-request', payload: missingContractId })
      expect(messagesService.findMe).not.toHaveBeenCalled()
    })

    it("returns the contract's messages on success", async () => {
      const data = [{ id: messageId }]
      messagesService.findMe.mockResolvedValue({ success: true, data })

      const result = await run(controller.findMe, makeCtx({ params: { contractId } }).ctx, reply)

      expect(messagesService.findMe).toHaveBeenCalledWith(userId, contractId)
      expect(asTagged(result)).toEqual({
        type: 'ok',
        payload: { success: true, data },
      })
    })

    it('propagates service exceptions without replying', async () => {
      messagesService.findMe.mockRejectedValue(new Error('Contract not found'))

      expect(
        run(controller.findMe, makeCtx({ params: { contractId } }).ctx, reply),
      ).rejects.toThrow('Contract not found')
      expect(reply.OK).not.toHaveBeenCalled()
    })
  })

  // ───────────────────────── delete ─────────────────────────
  describe('delete', () => {
    it('returns 400 when the message id is missing', async () => {
      const result = await run(controller.delete, makeCtx().ctx, reply)

      expect(asTagged(result)).toEqual({ type: 'bad-request', payload: missingMessageId })
      expect(messagesService.delete).not.toHaveBeenCalled()
    })

    it('returns 200 after deleting the message', async () => {
      messagesService.delete.mockResolvedValue({
        success: true,
        message: 'Message deleted successfully',
      })

      const result = await run(controller.delete, makeCtx({ params: { messageId } }).ctx, reply)

      expect(messagesService.delete).toHaveBeenCalledWith(currentUser, messageId)
      expect(asTagged(result)).toEqual({
        type: 'ok',
        payload: { success: true, message: 'Message deleted successfully' },
      })
    })

    it('propagates service exceptions without replying', async () => {
      messagesService.delete.mockRejectedValue(new Error('You are not allowed'))

      expect(run(controller.delete, makeCtx({ params: { messageId } }).ctx, reply)).rejects.toThrow(
        'You are not allowed',
      )
      expect(reply.OK).not.toHaveBeenCalled()
    })
  })
})
