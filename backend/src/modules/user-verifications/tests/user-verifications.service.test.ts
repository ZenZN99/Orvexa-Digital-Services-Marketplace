import { afterEach, beforeEach, describe, expect, it, mock, spyOn, type Mock } from 'bun:test'
import {
  Validator,
  BadRequestException,
  NotFoundException,
  UnprocessableEntityException,
} from 'lykosjs'
import type { NotificationsService } from '../../notifications/notifications.service'
import { NotificationType } from '../../notifications/schemas/enums/notification.enum'
import { UserRole } from '../../users/schemas/enums/users.enum'
import type { UserSchema } from '../../users/schemas/user.schema'
import { UpdateUserVerificationRule } from '../rules/update.rule'
import { UserVerificationStatus } from '../schemas/enums/user-verification.enum'
import type { UserVerificationSchema } from '../schemas/user-verification.schema'
import { UserVerificationsService } from '../user-verifications.service'

// ───────────────────────── types ─────────────────────────

type ValidationResult = ReturnType<typeof Validator.validate>

interface FakeImage {
  url: string
  publicId: string
}

interface FakeVerification {
  id: string
  userId: string
  status: UserVerificationStatus | null
  profileImage: FakeImage | null
  identityDocument: FakeImage | null
  rejectionReason: string | null
  reviewedBy: string | null
  reviewedAt: Date | null
  submittedAt: Date | null
  save: Mock<() => Promise<void>>
}

interface FakeUserVerificationSchema {
  findOne: Mock<(options: unknown) => Promise<FakeVerification | null>>
  findByPk: Mock<(id: string) => Promise<FakeVerification | null>>
  create: Mock<(data: unknown) => Promise<{ id: string }>>
  findAndCountAll: Mock<(options: unknown) => Promise<{ rows: unknown[]; count: number }>>
}

interface FakeUserSchema {
  findAll: Mock<(options: unknown) => Promise<{ id: string }[]>>
}

interface FakeNotificationsService {
  create: Mock<(data: unknown) => Promise<void>>
}

// ───────────────────────── helpers ─────────────────────────

const userId = 'user-1'
const adminId = 'admin-1'
const verificationId = 'verification-1'

const makeValidation = (valid: boolean, errors: unknown = [], data: unknown = {}) =>
  ({ valid, errors, data }) as unknown as ValidationResult

const makeVerification = (overrides: Partial<FakeVerification> = {}): FakeVerification => ({
  id: verificationId,
  userId,
  status: UserVerificationStatus.PENDING,
  profileImage: null,
  identityDocument: null,
  rejectionReason: null,
  reviewedBy: null,
  reviewedAt: null,
  submittedAt: null,
  save: mock(async (): Promise<void> => {}),
  ...overrides,
})

const makeFile = (name: string) => new File(['x'], name, { type: 'image/png' })

const makeFormData = () => {
  const formData = new FormData()

  formData.append('profileImage', makeFile('face.png'))
  formData.append('identityDocument', makeFile('passport.png'))

  return formData
}

const uploadedProfileImage = {
  url: 'https://cdn.test/face.png',
  publicId: 'public-face.png',
}

const uploadedIdentityDocument = {
  url: 'https://cdn.test/passport.png',
  publicId: 'public-passport.png',
}

const plain = (value: unknown): unknown => value

// ───────────────────────── Cloudinary mock ─────────────────────────

const cloudinaryMock = {
  images: {
    uploadImage: mock(
      async (file: File, _folder: string): Promise<FakeImage> => ({
        url: `https://cdn.test/${file.name}`,
        publicId: `public-${file.name}`,
      }),
    ),
    destroyImage: mock(async (_publicId: string): Promise<void> => {}),
  },
}

mock.module('../../../config/cloudinary/cloudinary', () => ({
  default: cloudinaryMock,
}))

// ───────────────────────── service import ─────────────────────────

const { UserVerificationsService: Service } = await import('../user-verifications.service')

// ───────────────────────── tests ─────────────────────────

describe('UserVerificationsService', () => {
  let userVerificationSchema: FakeUserVerificationSchema
  let userSchema: FakeUserSchema
  let notificationsService: FakeNotificationsService
  let service: UserVerificationsService

  beforeEach(() => {
    userVerificationSchema = {
      findOne: mock(async (_options: unknown): Promise<FakeVerification | null> => null),
      findByPk: mock(async (_id: string): Promise<FakeVerification | null> => null),
      create: mock(
        async (_data: unknown): Promise<{ id: string }> => ({
          id: verificationId,
        }),
      ),
      findAndCountAll: mock(
        async (_options: unknown): Promise<{ rows: unknown[]; count: number }> => ({
          rows: [],
          count: 0,
        }),
      ),
    }

    userSchema = {
      findAll: mock(async (_options: unknown): Promise<{ id: string }[]> => []),
    }

    notificationsService = {
      create: mock(async (_data: unknown): Promise<void> => {}),
    }

    cloudinaryMock.images.uploadImage.mockClear()
    cloudinaryMock.images.destroyImage.mockClear()

    service = new Service(
      userVerificationSchema as unknown as typeof UserVerificationSchema,
      userSchema as unknown as typeof UserSchema,
      notificationsService as unknown as NotificationsService,
    )
  })

  afterEach(() => {
    mock.restore()
  })

  // ───────────────────────── create ─────────────────────────

  describe('create', () => {
    beforeEach(() => {
      userSchema.findAll.mockResolvedValue([{ id: 'admin-1' }, { id: 'admin-2' }])
    })

    it('looks for an existing verification of the user', async () => {
      await service.create(userId, makeFormData())

      expect(userVerificationSchema.findOne).toHaveBeenCalledWith({
        where: { userId },
      })
    })

    it('throws BadRequestException when a request is already pending review', async () => {
      userVerificationSchema.findOne.mockResolvedValue(
        makeVerification({ status: UserVerificationStatus.PENDING }),
      )

      await expect(service.create(userId, makeFormData())).rejects.toBeInstanceOf(
        BadRequestException,
      )

      expect(cloudinaryMock.images.uploadImage).not.toHaveBeenCalled()
    })

    it('throws BadRequestException when the account is already verified', async () => {
      userVerificationSchema.findOne.mockResolvedValue(
        makeVerification({ status: UserVerificationStatus.APPROVED }),
      )

      await expect(service.create(userId, makeFormData())).rejects.toBeInstanceOf(
        BadRequestException,
      )

      expect(cloudinaryMock.images.uploadImage).not.toHaveBeenCalled()
    })

    describe('first request', () => {
      it('uploads the profile image and identity document to their folders', async () => {
        await service.create(userId, makeFormData())

        expect(cloudinaryMock.images.uploadImage).toHaveBeenCalledTimes(2)

        expect(cloudinaryMock.images.uploadImage).toHaveBeenCalledWith(
          expect.objectContaining({ name: 'face.png' }),
          'verifications/profile',
        )

        expect(cloudinaryMock.images.uploadImage).toHaveBeenCalledWith(
          expect.objectContaining({ name: 'passport.png' }),
          'verifications/identity',
        )
      })

      it('creates a pending verification with the uploaded images', async () => {
        await service.create(userId, makeFormData())

        expect(userVerificationSchema.create).toHaveBeenCalledWith({
          userId,
          profileImage: uploadedProfileImage,
          identityDocument: uploadedIdentityDocument,
          status: UserVerificationStatus.PENDING,
          submittedAt: expect.any(Date),
        })
      })

      it('notifies every admin about the new request', async () => {
        userVerificationSchema.create.mockResolvedValue({
          id: 'created-1',
        })

        await service.create(userId, makeFormData())

        expect(userSchema.findAll).toHaveBeenCalledWith({
          where: { role: UserRole.ADMIN },
        })

        expect(notificationsService.create).toHaveBeenCalledTimes(2)

        expect(notificationsService.create).toHaveBeenCalledWith({
          senderId: userId,
          receiverId: 'admin-1',
          targetId: 'created-1',
          type: NotificationType.USER_VERIFICATION,
          message: 'A new identity verification request has been submitted.',
          link: '/admin',
        })

        expect(notificationsService.create).toHaveBeenCalledWith(
          expect.objectContaining({ receiverId: 'admin-2' }),
        )
      })

      it('returns the created verification', async () => {
        const verification = { id: 'created-1' }

        userVerificationSchema.create.mockResolvedValue(verification)

        const result = await service.create(userId, makeFormData())

        expect(plain(result)).toEqual({
          type: 'created',
          data: verification,
        })
      })
    })

    describe('resubmission', () => {
      let existing: FakeVerification

      beforeEach(() => {
        existing = makeVerification({
          status: UserVerificationStatus.REJECTED,
          profileImage: {
            url: 'old-face.png',
            publicId: 'old-face',
          },
          identityDocument: {
            url: 'old-id.png',
            publicId: 'old-id',
          },
          rejectionReason: 'Blurry photo',
          reviewedBy: adminId,
          reviewedAt: new Date('2026-01-01'),
        })

        userVerificationSchema.findOne.mockResolvedValue(existing)
      })

      it('deletes the images of the rejected request', async () => {
        await service.create(userId, makeFormData())

        expect(cloudinaryMock.images.destroyImage).toHaveBeenCalledTimes(2)

        expect(cloudinaryMock.images.destroyImage).toHaveBeenCalledWith('old-face')

        expect(cloudinaryMock.images.destroyImage).toHaveBeenCalledWith('old-id')
      })

      it('updates the existing request and sends it for review again', async () => {
        await service.create(userId, makeFormData())

        expect(existing.profileImage).toEqual(uploadedProfileImage)
        expect(existing.identityDocument).toEqual(uploadedIdentityDocument)
        expect(existing.status).toBe(UserVerificationStatus.PENDING)
        expect(existing.rejectionReason).toBeNull()
        expect(existing.reviewedBy).toBeNull()
        expect(existing.reviewedAt).toBeNull()
        expect(existing.submittedAt).toBeInstanceOf(Date)

        expect(existing.save).toHaveBeenCalledTimes(1)
        expect(userVerificationSchema.create).not.toHaveBeenCalled()
      })

      it('works for a request that was reset by tryAgain', async () => {
        existing = makeVerification({ status: null })

        userVerificationSchema.findOne.mockResolvedValue(existing)

        const result = await service.create(userId, makeFormData())

        expect(cloudinaryMock.images.destroyImage).not.toHaveBeenCalled()
        expect(existing.status).toBe(UserVerificationStatus.PENDING)

        expect(plain(result)).toMatchObject({
          type: 'resubmitted',
        })
      })

      it('notifies every admin that the request was resubmitted', async () => {
        await service.create(userId, makeFormData())

        expect(notificationsService.create).toHaveBeenCalledTimes(2)

        expect(notificationsService.create).toHaveBeenCalledWith({
          senderId: userId,
          receiverId: 'admin-1',
          targetId: verificationId,
          type: NotificationType.USER_VERIFICATION,
          message: 'A user has resubmitted an identity verification request.',
          link: '/admin',
        })
      })

      it('returns the updated verification', async () => {
        const result = await service.create(userId, makeFormData())

        expect(plain(result)).toEqual({
          type: 'resubmitted',
          data: existing,
        })
      })
    })
  })

  // ───────────────────────── findPending ─────────────────────────

  describe('findPending', () => {
    it('lists pending requests with the default page and limit, oldest first', async () => {
      await service.findPending()

      expect(userVerificationSchema.findAndCountAll).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            status: UserVerificationStatus.PENDING,
          },
          include: [
            expect.objectContaining({
              as: 'user',
              attributes: ['id', 'firstName', 'lastName', 'email', 'isActive'],
              include: [
                expect.objectContaining({
                  as: 'profile',
                  attributes: ['id', 'avatar', 'cover', 'bio'],
                }),
              ],
            }),
          ],
          order: [['submittedAt', 'ASC']],
          limit: 10,
          offset: 0,
        }),
      )
    })

    it('derives the offset from the page and limit', async () => {
      await service.findPending(3, 5)

      expect(userVerificationSchema.findAndCountAll).toHaveBeenCalledWith(
        expect.objectContaining({
          limit: 5,
          offset: 10,
        }),
      )
    })

    it('returns the requests with the total, page and limit', async () => {
      const rows = [{ id: 'v1' }, { id: 'v2' }]

      userVerificationSchema.findAndCountAll.mockResolvedValue({
        rows,
        count: 12,
      })

      const result = await service.findPending(2, 5)

      expect(plain(result)).toEqual({
        verifications: rows,
        total: 12,
        page: 2,
        limit: 5,
      })
    })
  })

  // ───────────────────────── tryAgain ─────────────────────────

  describe('tryAgain', () => {
    it('throws NotFoundException when the user has no request', async () => {
      userVerificationSchema.findOne.mockResolvedValue(null)

      await expect(service.tryAgain(userId)).rejects.toBeInstanceOf(NotFoundException)

      expect(userVerificationSchema.findOne).toHaveBeenCalledWith({
        where: { userId },
      })
    })

    it('throws BadRequestException when the request is pending review', async () => {
      userVerificationSchema.findOne.mockResolvedValue(
        makeVerification({ status: UserVerificationStatus.PENDING }),
      )

      await expect(service.tryAgain(userId)).rejects.toBeInstanceOf(BadRequestException)
    })

    it('throws BadRequestException when the account is already verified', async () => {
      userVerificationSchema.findOne.mockResolvedValue(
        makeVerification({ status: UserVerificationStatus.APPROVED }),
      )

      await expect(service.tryAgain(userId)).rejects.toBeInstanceOf(BadRequestException)
    })

    it('deletes the images and resets the rejected request', async () => {
      const verification = makeVerification({
        status: UserVerificationStatus.REJECTED,
        profileImage: {
          url: 'face.png',
          publicId: 'face',
        },
        identityDocument: {
          url: 'id.png',
          publicId: 'id',
        },
        rejectionReason: 'Blurry photo',
        reviewedBy: adminId,
        reviewedAt: new Date(),
        submittedAt: new Date(),
      })

      userVerificationSchema.findOne.mockResolvedValue(verification)

      const result = await service.tryAgain(userId)

      expect(cloudinaryMock.images.destroyImage).toHaveBeenCalledTimes(2)
      expect(cloudinaryMock.images.destroyImage).toHaveBeenCalledWith('face')
      expect(cloudinaryMock.images.destroyImage).toHaveBeenCalledWith('id')

      expect(verification.profileImage).toBeNull()
      expect(verification.identityDocument).toBeNull()
      expect(verification.status).toBeNull()
      expect(verification.rejectionReason).toBeNull()
      expect(verification.reviewedBy).toBeNull()
      expect(verification.reviewedAt).toBeNull()
      expect(verification.submittedAt).toBeNull()

      expect(verification.save).toHaveBeenCalledTimes(1)

      expect(plain(result)).toEqual({
        data: verification,
      })
    })
  })

  // ───────────────────────── update ─────────────────────────

  describe('update', () => {
    const approveBody = {
      status: UserVerificationStatus.APPROVED,
      rejectionReason: null,
    }

    const rejectBody = {
      status: UserVerificationStatus.REJECTED,
      rejectionReason: '  Blurry photo  ',
    }

    let verification: FakeVerification

    beforeEach(() => {
      verification = makeVerification({
        status: UserVerificationStatus.PENDING,
      })

      userVerificationSchema.findByPk.mockResolvedValue(verification)

      spyOn(Validator, 'validate').mockReturnValue(makeValidation(true, [], approveBody))
    })

    it("throws NotFoundException when the request doesn't exist", async () => {
      userVerificationSchema.findByPk.mockResolvedValue(null)

      await expect(service.update(adminId, verificationId, approveBody)).rejects.toBeInstanceOf(
        NotFoundException,
      )

      expect(userVerificationSchema.findByPk).toHaveBeenCalledWith(verificationId)
    })

    it("throws BadRequestException when the request isn't pending review", async () => {
      userVerificationSchema.findByPk.mockResolvedValue(
        makeVerification({
          status: UserVerificationStatus.APPROVED,
        }),
      )

      await expect(service.update(adminId, verificationId, approveBody)).rejects.toBeInstanceOf(
        BadRequestException,
      )

      expect(Validator.validate).not.toHaveBeenCalled()
    })

    it('validates the body with the update rule', async () => {
      await service.update(adminId, verificationId, approveBody)

      expect(Validator.validate).toHaveBeenCalledWith(approveBody, UpdateUserVerificationRule)
    })

    it('throws UnprocessableEntityException when validation fails', async () => {
      const errors = [{ field: 'status', message: 'Status is invalid' }]

      spyOn(Validator, 'validate').mockReturnValue(makeValidation(false, errors))

      await expect(service.update(adminId, verificationId, approveBody)).rejects.toBeInstanceOf(
        UnprocessableEntityException,
      )

      expect(verification.save).not.toHaveBeenCalled()
    })

    it('throws BadRequestException when rejecting without a reason', async () => {
      const body = {
        status: UserVerificationStatus.REJECTED,
        rejectionReason: '   ',
      }

      spyOn(Validator, 'validate').mockReturnValue(makeValidation(true, [], body))

      await expect(service.update(adminId, verificationId, body)).rejects.toBeInstanceOf(
        BadRequestException,
      )

      expect(verification.save).not.toHaveBeenCalled()
      expect(notificationsService.create).not.toHaveBeenCalled()
    })

    it('approves the request and records the reviewer', async () => {
      const result = await service.update(adminId, verificationId, approveBody)

      expect(verification.status).toBe(UserVerificationStatus.APPROVED)

      expect(verification.rejectionReason).toBe(
        'Congratulations! Your identity has been verified successfully.',
      )

      expect(verification.reviewedBy).toBe(adminId)
      expect(verification.reviewedAt).toBeInstanceOf(Date)
      expect(verification.save).toHaveBeenCalledTimes(1)

      expect(plain(result)).toEqual({
        data: verification,
      })
    })

    it('notifies the user that the request was approved', async () => {
      await service.update(adminId, verificationId, approveBody)

      expect(notificationsService.create).toHaveBeenCalledWith({
        senderId: adminId,
        receiverId: userId,
        targetId: verificationId,
        type: NotificationType.USER_VERIFICATION_APPROVED,
        message: 'Your identity verification has been approved.',
        link: '/identity-verification',
      })
    })

    it('rejects the request with the trimmed reason and records the reviewer', async () => {
      spyOn(Validator, 'validate').mockReturnValue(makeValidation(true, [], rejectBody))

      await service.update(adminId, verificationId, rejectBody)

      expect(verification.status).toBe(UserVerificationStatus.REJECTED)
      expect(verification.rejectionReason).toBe('Blurry photo')
      expect(verification.reviewedBy).toBe(adminId)
      expect(verification.reviewedAt).toBeInstanceOf(Date)
      expect(verification.save).toHaveBeenCalledTimes(1)
    })

    it('notifies the user that the request was rejected', async () => {
      spyOn(Validator, 'validate').mockReturnValue(makeValidation(true, [], rejectBody))

      await service.update(adminId, verificationId, rejectBody)

      expect(notificationsService.create).toHaveBeenCalledWith({
        senderId: adminId,
        receiverId: userId,
        targetId: verificationId,
        type: NotificationType.USER_VERIFICATION_REJECTED,
        message: 'Your identity verification has been rejected.',
        link: '/identity-verification',
      })
    })
  })
})
