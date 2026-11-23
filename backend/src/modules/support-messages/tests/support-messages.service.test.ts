import { beforeEach, describe, expect, it, mock, type Mock } from 'bun:test'
import { BadRequestException, NotFoundException } from 'lykosjs'

import { SupportConversationStatus } from '../../support-conversations/schemas/enums/support-coversation.enum'
import type { SupportConversationSchema } from '../../support-conversations/schemas/support-conversation.schema'
import { UserRole } from '../../users/schemas/enums/users.enum'
import type { AuthenticationUser } from '../../users/schemas/user.schema'
import type { SupportMessageSchema } from '../schemas/support-message.schema'

// ───────────────────────── cloudinary mock ─────────────────────────

const cloudinaryMock = {
  images: {
    uploadImage: mock(async (file: File, _folder: string) => ({
      url: `https://cdn.test/${file.name}`,
      publicId: `public-${file.name}`,
    })),
    destroyImage: mock(async (_publicId: string) => undefined),
  },
}

mock.module('../../../config/cloudinary/cloudinary', () => ({
  default: cloudinaryMock,
}))

const { SupportMessagesService } = await import('../support-messages.service')

// ───────────────────────── types ─────────────────────────

interface FakeConversation {
  id: string
  userId: string
  status: SupportConversationStatus
  lastMessage: string | null
  lastMessageSenderId: string | null
  save: Mock<() => Promise<void>>
}

interface FakeMessage {
  id: string
  attachments: string[]
  destroy: Mock<() => Promise<void>>
}

interface FakeSupportMessageSchema {
  create: Mock<(data: unknown) => Promise<{ id: string }>>
  findByPk: Mock<(id: string, options?: unknown) => Promise<unknown>>
  findAll: Mock<(options: unknown) => Promise<unknown[]>>
  findOne: Mock<(options: unknown) => Promise<FakeMessage | null>>
  update: Mock<(values: unknown, options: unknown) => Promise<[number]>>
}

interface FakeSupportConversationSchema {
  findByPk: Mock<(id: string) => Promise<FakeConversation | null>>
}

// ───────────────────────── helpers ─────────────────────────

const ownerId = 'user-1'
const conversationId = 'conversation-1'
const messageId = 'message-1'

const memberRole = Object.values(UserRole).find(
  (role) => role !== UserRole.ADMIN && role !== UserRole.SUPPORT,
) as UserRole

const makeUser = (role: UserRole, id = ownerId): AuthenticationUser =>
  ({ id, role }) as unknown as AuthenticationUser

const owner = makeUser(memberRole)

const makeConversation = (overrides: Partial<FakeConversation> = {}): FakeConversation => ({
  id: conversationId,
  userId: ownerId,
  status: SupportConversationStatus.OPEN,
  lastMessage: null,
  lastMessageSenderId: null,
  save: mock(async (): Promise<void> => {}),
  ...overrides,
})

const makeFile = (name: string, content = 'image') =>
  new File([content], name, { type: 'image/png' })

const makeFormData = (message: string | null = 'Hello', attachments: (File | string)[] = []) => {
  const formData = new FormData()

  if (message !== null) {
    formData.append('message', message)
  }

  for (const attachment of attachments) {
    formData.append('attachments', attachment)
  }

  return formData
}

// ───────────────────────── tests ─────────────────────────

describe('SupportMessagesService', () => {
  let supportMessageSchema: FakeSupportMessageSchema
  let supportConversationSchema: FakeSupportConversationSchema
  let service: InstanceType<typeof SupportMessagesService>

  beforeEach(() => {
    cloudinaryMock.images.uploadImage.mockClear()
    cloudinaryMock.images.destroyImage.mockClear()

    supportMessageSchema = {
      create: mock(
        async (_data: unknown): Promise<{ id: string }> => ({
          id: messageId,
        }),
      ),
      findByPk: mock(async (_id: string, _options?: unknown): Promise<unknown> => null),
      findAll: mock(async (_options: unknown): Promise<unknown[]> => []),
      findOne: mock(async (_options: unknown): Promise<FakeMessage | null> => null),
      update: mock(async (_values: unknown, _options: unknown): Promise<[number]> => [0]),
    }

    supportConversationSchema = {
      findByPk: mock(async (_id: string): Promise<FakeConversation | null> => null),
    }

    service = new SupportMessagesService(
      supportMessageSchema as unknown as typeof SupportMessageSchema,
      supportConversationSchema as unknown as typeof SupportConversationSchema,
    )
  })

  // ───────────────────────── create ─────────────────────────

  describe('create', () => {
    let conversation: FakeConversation

    beforeEach(() => {
      conversation = makeConversation()

      supportConversationSchema.findByPk.mockResolvedValue(conversation)
    })

    it("throws NotFoundException when the conversation doesn't exist", async () => {
      supportConversationSchema.findByPk.mockResolvedValue(null)

      await expect(service.create(owner, conversationId, makeFormData())).rejects.toBeInstanceOf(
        NotFoundException,
      )

      expect(supportConversationSchema.findByPk).toHaveBeenCalledWith(conversationId)

      expect(supportMessageSchema.create).not.toHaveBeenCalled()
    })

    it("throws NotFoundException when a regular user isn't the owner", async () => {
      await expect(
        service.create(makeUser(memberRole, 'someone-else'), conversationId, makeFormData()),
      ).rejects.toBeInstanceOf(NotFoundException)

      expect(supportMessageSchema.create).not.toHaveBeenCalled()
    })

    for (const role of [UserRole.ADMIN, UserRole.SUPPORT]) {
      it(`allows ${role} users to write in any conversation`, async () => {
        const result = await service.create(
          makeUser(role, 'staff-1'),
          conversationId,
          makeFormData(),
        )

        expect(result.success).toBe(true)

        expect(supportMessageSchema.create).toHaveBeenCalledWith(
          expect.objectContaining({
            senderId: 'staff-1',
          }),
        )
      })
    }

    it('throws BadRequestException when the conversation is closed', async () => {
      supportConversationSchema.findByPk.mockResolvedValue(
        makeConversation({
          status: SupportConversationStatus.CLOSED,
        }),
      )

      await expect(service.create(owner, conversationId, makeFormData())).rejects.toBeInstanceOf(
        BadRequestException,
      )

      expect(supportMessageSchema.create).not.toHaveBeenCalled()
    })

    it('throws BadRequestException when more than 5 files are attached', async () => {
      const files = Array.from({ length: 6 }, (_, index) => makeFile(`file-${index}.png`))

      await expect(
        service.create(owner, conversationId, makeFormData('Hello', files)),
      ).rejects.toBeInstanceOf(BadRequestException)

      expect(cloudinaryMock.images.uploadImage).not.toHaveBeenCalled()
    })

    it('throws BadRequestException when there is no message or attachment', async () => {
      await expect(
        service.create(owner, conversationId, makeFormData(null)),
      ).rejects.toBeInstanceOf(BadRequestException)

      expect(supportMessageSchema.create).not.toHaveBeenCalled()
    })

    it('ignores empty files and rejects a blank message without valid attachments', async () => {
      await expect(
        service.create(
          owner,
          conversationId,
          makeFormData('   ', [makeFile('empty.png', ''), 'not-a-file']),
        ),
      ).rejects.toBeInstanceOf(BadRequestException)

      expect(cloudinaryMock.images.uploadImage).not.toHaveBeenCalled()
    })

    it('uploads every attachment to the support attachments folder', async () => {
      await service.create(
        owner,
        conversationId,
        makeFormData('Hello', [makeFile('a.png'), makeFile('b.png')]),
      )

      expect(cloudinaryMock.images.uploadImage).toHaveBeenCalledTimes(2)

      expect(cloudinaryMock.images.uploadImage).toHaveBeenCalledWith(
        expect.objectContaining({ name: 'a.png' }),
        'support-messages/attachments',
      )

      expect(cloudinaryMock.images.uploadImage).toHaveBeenCalledWith(
        expect.objectContaining({ name: 'b.png' }),
        'support-messages/attachments',
      )
    })

    it('creates an unread message with trimmed text and attachment URLs', async () => {
      await service.create(
        owner,
        conversationId,
        makeFormData('  Hello  ', [makeFile('a.png'), makeFile('b.png')]),
      )

      expect(supportMessageSchema.create).toHaveBeenCalledWith({
        conversationId,
        senderId: ownerId,
        message: 'Hello',
        attachments: ['https://cdn.test/a.png', 'https://cdn.test/b.png'],
        isRead: false,
      })
    })

    it('stores a null message when only attachments are sent', async () => {
      await service.create(owner, conversationId, makeFormData(null, [makeFile('a.png')]))

      expect(supportMessageSchema.create).toHaveBeenCalledWith(
        expect.objectContaining({
          message: null,
          attachments: ['https://cdn.test/a.png'],
        }),
      )

      expect(conversation.lastMessage).toBe('Attachment')
    })

    it("updates the conversation's last message and sender", async () => {
      await service.create(owner, conversationId, makeFormData('  Hello  '))

      expect(conversation.lastMessage).toBe('Hello')
      expect(conversation.lastMessageSenderId).toBe(ownerId)
      expect(conversation.save).toHaveBeenCalledTimes(1)
    })

    it('loads the created message with its sender', async () => {
      const fullMessage = {
        id: messageId,
        message: 'Hello',
      } as SupportMessageSchema

      supportMessageSchema.findByPk.mockResolvedValue(fullMessage)

      const result = await service.create(owner, conversationId, makeFormData())

      expect(supportMessageSchema.findByPk).toHaveBeenCalledWith(
        messageId,
        expect.objectContaining({
          include: [
            expect.objectContaining({
              as: 'sender',
              attributes: ['id', 'firstName', 'lastName', 'role'],
              include: [
                expect.objectContaining({
                  as: 'profile',
                  attributes: ['avatar'],
                }),
              ],
            }),
          ],
        }),
      )

      expect(result).toEqual({
        success: true,
        message: 'Support message created successfully',
        data: fullMessage,
      })
    })
  })

  // ───────────────────────── findAll ─────────────────────────

  describe('findAll', () => {
    it("throws NotFoundException when the conversation doesn't exist", async () => {
      await expect(service.findAll(owner, conversationId)).rejects.toBeInstanceOf(NotFoundException)

      expect(supportMessageSchema.findAll).not.toHaveBeenCalled()
    })

    it("throws NotFoundException when a regular user isn't the owner", async () => {
      supportConversationSchema.findByPk.mockResolvedValue(makeConversation())

      await expect(
        service.findAll(makeUser(memberRole, 'someone-else'), conversationId),
      ).rejects.toBeInstanceOf(NotFoundException)

      expect(supportMessageSchema.findAll).not.toHaveBeenCalled()
    })

    for (const role of [UserRole.ADMIN, UserRole.SUPPORT]) {
      it(`allows ${role} users to access any conversation`, async () => {
        supportConversationSchema.findByPk.mockResolvedValue(makeConversation())

        const result = await service.findAll(makeUser(role, 'staff-1'), conversationId)

        expect(result.success).toBe(true)
        expect(supportMessageSchema.findAll).toHaveBeenCalled()
      })
    }

    it('returns messages with their senders, oldest first', async () => {
      const messages = [{ id: 'message-1' }, { id: 'message-2' }] as SupportMessageSchema[]

      supportConversationSchema.findByPk.mockResolvedValue(makeConversation())

      supportMessageSchema.findAll.mockResolvedValue(messages)

      const result = await service.findAll(owner, conversationId)

      expect(supportMessageSchema.findAll).toHaveBeenCalledWith({
        where: { conversationId },
        include: [
          expect.objectContaining({
            as: 'sender',
            attributes: ['id', 'firstName', 'lastName', 'email', 'role'],
            include: [
              expect.objectContaining({
                as: 'profile',
                attributes: ['avatar'],
              }),
            ],
          }),
        ],
        order: [['createdAt', 'ASC']],
      })

      expect(result).toEqual({
        success: true,
        data: messages,
      })
    })
  })

  // ───────────────────────── markAllAsRead ─────────────────────────

  describe('markAllAsRead', () => {
    it("throws NotFoundException when the conversation doesn't exist", async () => {
      await expect(service.markAllAsRead(owner, conversationId)).rejects.toBeInstanceOf(
        NotFoundException,
      )

      expect(supportMessageSchema.update).not.toHaveBeenCalled()
    })

    it("throws NotFoundException when a regular user isn't the owner", async () => {
      supportConversationSchema.findByPk.mockResolvedValue(makeConversation())

      await expect(
        service.markAllAsRead(makeUser(memberRole, 'someone-else'), conversationId),
      ).rejects.toBeInstanceOf(NotFoundException)

      expect(supportMessageSchema.update).not.toHaveBeenCalled()
    })

    for (const role of [UserRole.ADMIN, UserRole.SUPPORT]) {
      it(`allows ${role} users to mark messages as read`, async () => {
        supportConversationSchema.findByPk.mockResolvedValue(makeConversation())

        const result = await service.markAllAsRead(makeUser(role, 'staff-1'), conversationId)

        expect(result.success).toBe(true)
        expect(supportMessageSchema.update).toHaveBeenCalled()
      })
    }

    it('marks all unread messages in the conversation as read', async () => {
      supportConversationSchema.findByPk.mockResolvedValue(makeConversation())

      supportMessageSchema.update.mockResolvedValue([3])

      const result = await service.markAllAsRead(owner, conversationId)

      expect(supportMessageSchema.update).toHaveBeenCalledWith(
        { isRead: true },
        {
          where: {
            conversationId,
            isRead: false,
          },
        },
      )

      expect(result).toEqual({
        success: true,
        message: 'All support messages marked as read successfully',
        data: [3],
      })
    })
  })

  // ───────────────────────── delete ─────────────────────────

  describe('delete', () => {
    it("returns an error when the message doesn't exist in the conversation", async () => {
      supportMessageSchema.findOne.mockResolvedValue(null)

      const result = await service.delete(conversationId, messageId)

      expect(supportMessageSchema.findOne).toHaveBeenCalledWith({
        where: {
          id: messageId,
          conversationId,
        },
      })

      expect(result).toEqual({
        error: true,
        message: 'Support message not found',
      })
    })

    it('deletes all attachments and then destroys the message', async () => {
      const message: FakeMessage = {
        id: messageId,
        attachments: ['https://cdn.test/a.png', 'https://cdn.test/b.png'],
        destroy: mock(async (): Promise<void> => {}),
      }

      supportMessageSchema.findOne.mockResolvedValue(message)

      const result = await service.delete(conversationId, messageId)

      expect(cloudinaryMock.images.destroyImage).toHaveBeenCalledTimes(2)

      expect(cloudinaryMock.images.destroyImage).toHaveBeenNthCalledWith(
        1,
        'https://cdn.test/a.png',
      )

      expect(cloudinaryMock.images.destroyImage).toHaveBeenNthCalledWith(
        2,
        'https://cdn.test/b.png',
      )

      expect(message.destroy).toHaveBeenCalledTimes(1)

      expect(result).toEqual({
        success: true,
        message: 'Support message deleted successfully',
      })
    })

    it('does not destroy the message if deleting an attachment fails', async () => {
      const message: FakeMessage = {
        id: messageId,
        attachments: ['https://cdn.test/a.png'],
        destroy: mock(async (): Promise<void> => {}),
      }

      supportMessageSchema.findOne.mockResolvedValue(message)

      cloudinaryMock.images.destroyImage.mockRejectedValueOnce(
        new Error('Cloudinary deletion failed'),
      )

      await expect(service.delete(conversationId, messageId)).rejects.toThrow(
        'Cloudinary deletion failed',
      )

      expect(message.destroy).not.toHaveBeenCalled()
    })
  })
})
