import { beforeEach, describe, expect, it, mock, type Mock } from 'bun:test'
import type { ContextHandler } from 'lykosjs'
import { buildPagination } from '../../../utilities/pagination'
import type { AuthenticationUser } from '../../users/schemas/user.schema'
import { SupportConversationsController } from '../support-conversations.controller'
import type { SupportConversationsService } from '../support-conversations.service'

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

interface FakeSupportConversationsService {
  create: Mock<(userId: string) => Promise<{ conversation: unknown }>>
  findAll: Mock<
    (
      page?: number,
      limit?: number,
      offset?: number,
    ) => Promise<{ conversations: unknown[]; total: number }>
  >
  findMe: Mock<(userId: string) => Promise<{ conversations: unknown[] }>>
  findOne: Mock<(userId: string, conversationId: string) => Promise<{ conversation: unknown }>>
  toggle: Mock<
    (
      adminId: string,
      conversationId: string,
    ) => Promise<{ success: boolean; message: string; data: unknown }>
  >
}

// ───────────────────────── helpers ─────────────────────────

const conversationId = 'conversation-1'

const currentUser = { id: 'user-1' } as unknown as AuthenticationUser

const makeCtx = (
  options: { params?: { conversationId?: string }; query?: URLSearchParams } = {},
) => ({
  user: currentUser,
  params: options.params ?? {},
  query: options.query ?? new URLSearchParams(),
})

const tagged = (type: string) => mock((payload: unknown): Tagged => ({ type, payload }))

const asTagged = (result: unknown): Tagged => result as Tagged

const run = (handler: ContextHandler, ctx: ReturnType<typeof makeCtx>, reply: FakeReply) =>
  handler(ctx as unknown as HandlerCtx, reply as unknown as HandlerReply)

const missingIdPayload = {
  success: false,
  message: 'Support conversation ID is required.',
}

// ───────────────────────── tests ─────────────────────────

describe('SupportConversationsController', () => {
  let supportConversationsService: FakeSupportConversationsService
  let reply: FakeReply
  let controller: SupportConversationsController

  beforeEach(() => {
    supportConversationsService = {
      create: mock(async () => ({ conversation: null as unknown })),
      findAll: mock(async () => ({ conversations: [] as unknown[], total: 0 })),
      findMe: mock(async () => ({ conversations: [] as unknown[] })),
      findOne: mock(async () => ({ conversation: null as unknown })),
      toggle: mock(async () => ({ success: true, message: 'toggled', data: null as unknown })),
    }

    reply = {
      OK: tagged('ok'),
      Created: tagged('created'),
      BadRequest: tagged('bad-request'),
    }

    controller = new SupportConversationsController(
      supportConversationsService as unknown as SupportConversationsService,
    )
  })

  // ───────────────────────── create ─────────────────────────
  describe('create', () => {
    it('returns 201 with the created conversation', async () => {
      const conversation = { id: conversationId }
      supportConversationsService.create.mockResolvedValue({ conversation })

      const result = await run(controller.create, makeCtx(), reply)

      expect(supportConversationsService.create).toHaveBeenCalledWith(currentUser.id)
      expect(asTagged(result)).toEqual({
        type: 'created',
        payload: {
          success: true,
          message: 'Support conversation created succssfully',
          data: conversation,
        },
      })
    })

    it('propagates service exceptions without replying', async () => {
      supportConversationsService.create.mockRejectedValue(
        new Error('You already have an open support conversation'),
      )

      expect(run(controller.create, makeCtx(), reply)).rejects.toThrow(
        'You already have an open support conversation',
      )
      expect(reply.Created).not.toHaveBeenCalled()
    })
  })

  // ───────────────────────── findAll ─────────────────────────
  describe('findAll', () => {
    it('passes the request pagination to the service and builds the pagination from the total', async () => {
      const ctx = makeCtx({ query: new URLSearchParams({ page: '2', limit: '5' }) })
      const conversations = [{ id: conversationId }]
      supportConversationsService.findAll.mockResolvedValue({ conversations, total: 12 })

      const result = await run(controller.findAll, ctx, reply)

      expect(supportConversationsService.findAll).toHaveBeenCalledWith(2, 5, 5)
      expect(asTagged(result)).toEqual({
        type: 'ok',
        payload: {
          success: true,
          data: {
            conversations,
            pagination: buildPagination(12, 2, 5),
          },
        },
      })
    })
  })

  // ───────────────────────── findMe ─────────────────────────
  describe('findMe', () => {
    it("returns the current user's conversations", async () => {
      const conversations = [{ id: conversationId }]
      supportConversationsService.findMe.mockResolvedValue({ conversations })

      const result = await run(controller.findMe, makeCtx(), reply)

      expect(supportConversationsService.findMe).toHaveBeenCalledWith(currentUser.id)
      expect(asTagged(result)).toEqual({
        type: 'ok',
        payload: { success: true, data: conversations },
      })
    })
  })

  // ───────────────────────── findOne ─────────────────────────
  describe('findOne', () => {
    it('returns 400 when the conversation id is missing', async () => {
      const result = await run(controller.findOne, makeCtx(), reply)

      expect(asTagged(result)).toEqual({ type: 'bad-request', payload: missingIdPayload })
      expect(supportConversationsService.findOne).not.toHaveBeenCalled()
    })

    it('returns the conversation on success', async () => {
      const conversation = { id: conversationId }
      supportConversationsService.findOne.mockResolvedValue({ conversation })

      const result = await run(controller.findOne, makeCtx({ params: { conversationId } }), reply)

      expect(supportConversationsService.findOne).toHaveBeenCalledWith(
        currentUser.id,
        conversationId,
      )
      expect(asTagged(result)).toEqual({
        type: 'ok',
        payload: { success: true, data: conversation },
      })
    })

    it('propagates service exceptions without replying', async () => {
      supportConversationsService.findOne.mockRejectedValue(new Error('Conversation not found'))

      expect(
        run(controller.findOne, makeCtx({ params: { conversationId } }), reply),
      ).rejects.toThrow('Conversation not found')
      expect(reply.OK).not.toHaveBeenCalled()
    })
  })

  // ───────────────────────── toggle ─────────────────────────
  describe('toggle', () => {
    it('returns 400 when the conversation id is missing', async () => {
      const result = await run(controller.toggle, makeCtx(), reply)

      expect(asTagged(result)).toEqual({ type: 'bad-request', payload: missingIdPayload })
      expect(supportConversationsService.toggle).not.toHaveBeenCalled()
    })

    it('returns the toggled conversation with the service message', async () => {
      const data = { id: conversationId }
      supportConversationsService.toggle.mockResolvedValue({
        success: true,
        message: 'Support conversation closed successfully',
        data,
      })

      const result = await run(controller.toggle, makeCtx({ params: { conversationId } }), reply)

      expect(supportConversationsService.toggle).toHaveBeenCalledWith(
        currentUser.id,
        conversationId,
      )
      expect(asTagged(result)).toEqual({
        type: 'ok',
        payload: {
          success: true,
          message: 'Support conversation closed successfully',
          data,
        },
      })
    })

    it('propagates service exceptions without replying', async () => {
      supportConversationsService.toggle.mockRejectedValue(new Error('Conversation not found'))

      expect(
        run(controller.toggle, makeCtx({ params: { conversationId } }), reply),
      ).rejects.toThrow('Conversation not found')
      expect(reply.OK).not.toHaveBeenCalled()
    })
  })
})
