import { afterEach, beforeEach, describe, expect, it, mock, spyOn, type Mock } from 'bun:test'
import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
  UnprocessableEntityException,
  Validator,
} from 'lykosjs'
import cloudinary from '../../../config/cloudinary/cloudinary'
import { buildPagination } from '../../../utilities/pagination'
import type { FreelancerSchema } from '../../freelancers/schemas/freelancer.schema'
import type { NotificationsService } from '../../notifications/notifications.service'
import { NotificationType } from '../../notifications/schemas/enums/notification.enum'
import { UserRole } from '../../users/schemas/enums/users.enum'
import type { AuthenticationUser, UserSchema } from '../../users/schemas/user.schema'
import { CreateServiceRule } from '../rules/create'
import { UpdateServiceRule } from '../rules/update'
import { UpdateServiceStatusRule } from '../rules/update-status'
import { ServiceStatus } from '../schemas/enums/service.enum'
import type { ServiceSchema } from '../schemas/service.schema'
import { ServicesService } from '../services.service'

// ───────────────────────── types ─────────────────────────

interface FakeImage {
  url: string
  publicId: string
}

interface FakeService {
  id: string
  freelancerId: string
  status: ServiceStatus
  reason: string | null
  images: FakeImage[]
  update: Mock<(values: Record<string, unknown>) => Promise<void>>
  save: Mock<() => Promise<void>>
  destroy: Mock<() => Promise<void>>
}

interface FakeFreelancer {
  id: string
  userId: string
}

interface FakeServiceSchema {
  create: Mock<(data: unknown) => Promise<{ id: string }>>
  count: Mock<(options: unknown) => Promise<number>>
  findAndCountAll: Mock<(options: unknown) => Promise<{ rows: unknown[]; count: number }>>
  findAll: Mock<(options: unknown) => Promise<unknown[]>>
  findOne: Mock<(options: unknown) => Promise<FakeService | null>>
  findByPk: Mock<(id: string) => Promise<FakeService | null>>
}

interface FakeFreelancerSchema {
  findOne: Mock<(options: unknown) => Promise<FakeFreelancer | null>>
  findByPk: Mock<(id: string) => Promise<FakeFreelancer | null>>
}

interface FakeUserSchema {
  findAll: Mock<(options: unknown) => Promise<{ id: string }[]>>
}

interface FakeNotificationsService {
  create: Mock<(data: unknown) => Promise<void>>
}

// ───────────────────────── helpers ─────────────────────────

const userId = 'user-1'
const serviceId = 'service-1'
const freelancerId = 'freelancer-1'
const adminId = 'admin-1'

const makeFreelancer = (overrides: Partial<FakeFreelancer> = {}): FakeFreelancer => ({
  id: freelancerId,
  userId,
  ...overrides,
})

// Like a Sequelize instance, `update` assigns the new values onto the service.
const makeService = (overrides: Partial<FakeService> = {}): FakeService => {
  const fake: FakeService = {
    id: serviceId,
    freelancerId,
    status: ServiceStatus.PUBLISHED,
    reason: null,
    images: [{ url: 'old-1.png', publicId: 'old-1' }],
    update: mock(async (values: Record<string, unknown>): Promise<void> => {
      Object.assign(fake, values)
    }),
    save: mock(async (): Promise<void> => {}),
    destroy: mock(async (): Promise<void> => {}),
  }

  return Object.assign(fake, overrides)
}

const makeImage = (name: string, content = 'x') => new File([content], name, { type: 'image/png' })

type FormFields = Record<string, string | string[]>

// `create` reads features/keywords with `formData.getAll(...)` (one entry per value).
const defaultFields: FormFields = {
  category: 'design',
  title: 'Logo design',
  description: 'I design logos',
  price: '100',
  deliveryDays: '3',
  features: ['feature'],
  keywords: ['keyword'],
}

// `update` reads features/keywords with `JSON.parse(formData.get(...))`.
const updateFields: FormFields = {
  ...defaultFields,
  features: JSON.stringify(['feature']),
  keywords: JSON.stringify(['keyword']),
}

const makeFormData = (
  images: (File | string)[] = [makeImage('a.png')],
  fields: FormFields = defaultFields,
) => {
  const formData = new FormData()

  for (const [name, value] of Object.entries(fields)) {
    if (Array.isArray(value)) {
      for (const item of value) formData.append(name, item)
    } else {
      formData.append(name, value)
    }
  }
  for (const image of images) formData.append('images', image)

  return formData
}

const makeUpdateFormData = (images: (File | string)[] = [makeImage('a.png')]) =>
  makeFormData(images, updateFields)

const parsedBody = {
  category: 'design',
  title: 'Logo design',
  description: 'I design logos',
  price: 100,
  deliveryDays: 3,
  features: ['feature'],
  keywords: ['keyword'],
}

const makeUser = (role: UserRole): AuthenticationUser =>
  ({ id: userId, role }) as unknown as AuthenticationUser

const plain = (value: unknown): unknown => value

// Resolves with the thrown value (or null) so we can inspect it.
const captureError = (promise: Promise<unknown>): Promise<unknown> =>
  promise.then(
    () => null,
    (error: unknown) => error,
  )

// ───────────────────────── tests ─────────────────────────

describe('ServicesService', () => {
  let serviceSchema: FakeServiceSchema
  let freelancerSchema: FakeFreelancerSchema
  let userSchema: FakeUserSchema
  let notificationsService: FakeNotificationsService
  let service: ServicesService

  let validateSpy: Mock<(...args: unknown[]) => unknown>
  let uploadSpy: Mock<(file: File, folder: string) => Promise<FakeImage>>
  let destroyImageSpy: Mock<(publicId: string) => Promise<void>>

  beforeEach(() => {
    // `cloudinary` is a module singleton used directly by the service.
    uploadSpy = spyOn(cloudinary.images, 'uploadImage') as unknown as typeof uploadSpy
    uploadSpy.mockImplementation(
      async (file: File, _folder: string): Promise<FakeImage> => ({
        url: `https://cdn.test/${file.name}`,
        publicId: `public-${file.name}`,
      }),
    )
    destroyImageSpy = spyOn(cloudinary.images, 'destroyImage') as unknown as typeof destroyImageSpy
    destroyImageSpy.mockResolvedValue(undefined)

    validateSpy = spyOn(Validator, 'validate') as unknown as Mock<(...args: unknown[]) => unknown>
    validateSpy.mockReturnValue({ valid: true, errors: [], data: parsedBody })

    serviceSchema = {
      create: mock(async (_data: unknown): Promise<{ id: string }> => ({ id: serviceId })),
      count: mock(async (_options: unknown): Promise<number> => 0),
      findAndCountAll: mock(async (_options: unknown) => ({
        rows: [] as unknown[],
        count: 0,
      })),
      findAll: mock(async (_options: unknown): Promise<unknown[]> => []),
      findOne: mock(async (_options: unknown): Promise<FakeService | null> => null),
      findByPk: mock(async (_id: string): Promise<FakeService | null> => null),
    }
    freelancerSchema = {
      findOne: mock(async (_options: unknown): Promise<FakeFreelancer | null> => null),
      findByPk: mock(async (_id: string): Promise<FakeFreelancer | null> => null),
    }
    userSchema = {
      findAll: mock(async (_options: unknown): Promise<{ id: string }[]> => []),
    }
    notificationsService = {
      create: mock(async (_data: unknown): Promise<void> => {}),
    }

    service = new ServicesService(
      serviceSchema as unknown as typeof ServiceSchema,
      freelancerSchema as unknown as typeof FreelancerSchema,
      userSchema as unknown as typeof UserSchema,
      notificationsService as unknown as NotificationsService,
    )
  })

  afterEach(() => {
    validateSpy.mockRestore()
    uploadSpy.mockRestore()
    destroyImageSpy.mockRestore()
  })

  // ───────────────────────── create ─────────────────────────
  describe('create', () => {
    // Everything is in place for a successful creation; each test breaks one thing.
    beforeEach(() => {
      freelancerSchema.findOne.mockResolvedValue(makeFreelancer())
      userSchema.findAll.mockResolvedValue([{ id: 'admin-1' }, { id: 'admin-2' }])
    })

    it("throws NotFoundException when the user isn't a freelancer", async () => {
      freelancerSchema.findOne.mockResolvedValue(null)

      const error = await captureError(service.create(userId, makeFormData()))

      expect(error).toBeInstanceOf(NotFoundException)
      expect(freelancerSchema.findOne).toHaveBeenCalledWith({ where: { userId } })
      expect(serviceSchema.count).not.toHaveBeenCalled()
    })

    it('throws BadRequestException when the freelancer already has 15 services', async () => {
      serviceSchema.count.mockResolvedValue(15)

      const error = await captureError(service.create(userId, makeFormData()))

      expect(error).toBeInstanceOf(BadRequestException)
      expect(serviceSchema.count).toHaveBeenCalledWith({ where: { freelancerId } })
      expect(validateSpy).not.toHaveBeenCalled()
    })

    it('parses the form fields and validates them with the create service rule', async () => {
      await service.create(userId, makeFormData())

      expect(validateSpy).toHaveBeenCalledWith(parsedBody, CreateServiceRule)
    })

    it('collects every features and keywords value sent in the form', async () => {
      await service.create(
        userId,
        makeFormData([makeImage('a.png')], {
          ...defaultFields,
          features: ['feature-1', 'feature-2'],
          keywords: ['keyword-1', 'keyword-2'],
        }),
      )

      expect(validateSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          features: ['feature-1', 'feature-2'],
          keywords: ['keyword-1', 'keyword-2'],
        }),
        CreateServiceRule,
      )
    })

    it('defaults features and keywords to empty lists when the form has none', async () => {
      const { features: _features, keywords: _keywords, ...fields } = defaultFields

      await service.create(userId, makeFormData([makeImage('a.png')], fields))

      expect(validateSpy).toHaveBeenCalledWith(
        expect.objectContaining({ features: [], keywords: [] }),
        CreateServiceRule,
      )
    })

    it('throws UnprocessableEntityException when the form is invalid', async () => {
      validateSpy.mockReturnValue({
        valid: false,
        errors: [{ field: 'title', message: 'Title is required' }],
      })

      const error = await captureError(service.create(userId, makeFormData()))

      expect(error).toBeInstanceOf(UnprocessableEntityException)
      expect(uploadSpy).not.toHaveBeenCalled()
    })

    it('throws BadRequestException when no image is sent', async () => {
      const error = await captureError(service.create(userId, makeFormData([])))

      expect(error).toBeInstanceOf(BadRequestException)
      expect(serviceSchema.create).not.toHaveBeenCalled()
    })

    it('ignores empty files and text values when counting the images', async () => {
      const error = await captureError(
        service.create(userId, makeFormData([makeImage('empty.png', ''), 'not-a-file'])),
      )

      expect(error).toBeInstanceOf(BadRequestException)
      expect(uploadSpy).not.toHaveBeenCalled()
    })

    it('throws BadRequestException when more than 5 images are sent', async () => {
      const images = Array.from({ length: 6 }, (_, index) => makeImage(`image-${index}.png`))

      const error = await captureError(service.create(userId, makeFormData(images)))

      expect(error).toBeInstanceOf(BadRequestException)
      expect(uploadSpy).not.toHaveBeenCalled()
    })

    it('uploads every image to the services folder', async () => {
      await service.create(userId, makeFormData([makeImage('a.png'), makeImage('b.png')]))

      expect(uploadSpy).toHaveBeenCalledTimes(2)
      expect(uploadSpy).toHaveBeenCalledWith(expect.objectContaining({ name: 'a.png' }), 'services')
      expect(uploadSpy).toHaveBeenCalledWith(expect.objectContaining({ name: 'b.png' }), 'services')
    })

    it('creates a pending service with the validated data and the uploaded images', async () => {
      await service.create(userId, makeFormData([makeImage('a.png'), makeImage('b.png')]))

      expect(serviceSchema.create).toHaveBeenCalledWith({
        freelancerId,
        category: 'design',
        title: 'Logo design',
        description: 'I design logos',
        features: ['feature'],
        keywords: ['keyword'],
        price: 100,
        deliveryDays: 3,
        images: [
          { url: 'https://cdn.test/a.png', publicId: 'public-a.png' },
          { url: 'https://cdn.test/b.png', publicId: 'public-b.png' },
        ],
        status: ServiceStatus.PENDING,
      })
    })

    it('notifies every admin that a service is waiting for review', async () => {
      serviceSchema.create.mockResolvedValue({ id: 'created-service' })

      await service.create(userId, makeFormData())

      expect(userSchema.findAll).toHaveBeenCalledWith({ where: { role: UserRole.ADMIN } })
      expect(notificationsService.create).toHaveBeenCalledTimes(2)
      expect(notificationsService.create).toHaveBeenCalledWith({
        senderId: userId,
        receiverId: 'admin-1',
        targetId: 'created-service',
        type: NotificationType.SERVICE_REVIEW,
        message: 'A new service is waiting for your review.',
        link: '/admin',
      })
      expect(notificationsService.create).toHaveBeenCalledWith(
        expect.objectContaining({ receiverId: 'admin-2' }),
      )
    })

    it('returns the created service', async () => {
      const created = { id: 'created-service' }
      serviceSchema.create.mockResolvedValue(created)

      const result = await service.create(userId, makeFormData())

      expect(plain(result)).toEqual({
        success: true,
        message: 'Service created successfully',
        data: created,
      })
    })

    it('deletes the uploaded images and rethrows when creating the service fails', async () => {
      serviceSchema.create.mockRejectedValue(new Error('boom'))

      await expect(
        service.create(userId, makeFormData([makeImage('a.png'), makeImage('b.png')])),
      ).rejects.toThrow('boom')

      expect(destroyImageSpy).toHaveBeenCalledTimes(2)
      expect(destroyImageSpy).toHaveBeenCalledWith('public-a.png')
      expect(destroyImageSpy).toHaveBeenCalledWith('public-b.png')
    })

    it('deletes the images that were already uploaded when a later upload fails', async () => {
      uploadSpy
        .mockResolvedValueOnce({ url: 'https://cdn.test/a.png', publicId: 'public-a.png' })
        .mockRejectedValueOnce(new Error('boom'))

      await expect(
        service.create(userId, makeFormData([makeImage('a.png'), makeImage('b.png')])),
      ).rejects.toThrow('boom')

      expect(destroyImageSpy).toHaveBeenCalledTimes(1)
      expect(destroyImageSpy).toHaveBeenCalledWith('public-a.png')
      expect(serviceSchema.create).not.toHaveBeenCalled()
    })

    it('rethrows the original error even when deleting an image fails', async () => {
      serviceSchema.create.mockRejectedValue(new Error('boom'))
      destroyImageSpy.mockRejectedValue(new Error('cloudinary down'))

      await expect(service.create(userId, makeFormData())).rejects.toThrow('boom')
    })

    it.todo(
      'keeps the images of the created service when notifying the admins fails (they are deleted while the service still exists)',
    )
  })

  // ───────────────────────── findAll ─────────────────────────
  describe('findAll', () => {
    it('lists published services with the default page and limit', async () => {
      await service.findAll()

      expect(serviceSchema.findAndCountAll).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { status: ServiceStatus.PUBLISHED },
          include: [expect.objectContaining({ as: 'freelancer' })],
          limit: 10,
          offset: 0,
          order: [['createdAt', 'DESC']],
        }),
      )
    })

    it('derives the offset from the page and limit', async () => {
      await service.findAll(3, 5)

      expect(serviceSchema.findAndCountAll).toHaveBeenCalledWith(
        expect.objectContaining({ limit: 5, offset: 10 }),
      )
    })

    it('returns the services with their pagination', async () => {
      const rows = [{ id: 's1' }, { id: 's2' }]
      serviceSchema.findAndCountAll.mockResolvedValue({ rows, count: 12 })

      const result = await service.findAll(2, 5)

      expect(plain(result)).toEqual({
        success: true,
        data: rows,
        pagination: buildPagination(12, 2, 5),
      })
    })
  })

  // ───────────────────────── findMe / findByFreelancer ─────────────────────────
  for (const method of ['findMe', 'findByFreelancer'] as const) {
    describe(method, () => {
      it("throws NotFoundException when the user isn't a freelancer", async () => {
        freelancerSchema.findOne.mockResolvedValue(null)

        const error = await captureError(service[method](userId))

        expect(error).toBeInstanceOf(NotFoundException)
        expect(freelancerSchema.findOne).toHaveBeenCalledWith({ where: { userId } })
        expect(serviceSchema.findAll).not.toHaveBeenCalled()
      })

      it("returns the freelancer's services, newest first", async () => {
        const services = [{ id: 's1' }, { id: 's2' }]
        freelancerSchema.findOne.mockResolvedValue(makeFreelancer())
        serviceSchema.findAll.mockResolvedValue(services)

        const result = await service[method](userId)

        expect(serviceSchema.findAll).toHaveBeenCalledWith({
          where: { freelancerId },
          order: [['createdAt', 'DESC']],
        })
        expect(plain(result)).toEqual({ success: true, data: services })
      })
    })
  }

  // ───────────────────────── findOne ─────────────────────────
  describe('findOne', () => {
    it("throws NotFoundException when the service isn't published or doesn't exist", async () => {
      serviceSchema.findOne.mockResolvedValue(null)

      const error = await captureError(service.findOne(serviceId))

      expect(error).toBeInstanceOf(NotFoundException)
      expect(serviceSchema.findOne).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: serviceId, status: ServiceStatus.PUBLISHED },
        }),
      )
    })

    it('returns the service', async () => {
      const found = makeService()
      serviceSchema.findOne.mockResolvedValue(found)

      const result = await service.findOne(serviceId)

      expect(plain(result)).toEqual({ success: true, data: found })
    })
  })

  // ───────────────────────── findPending ─────────────────────────
  describe('findPending', () => {
    it('lists pending services with the default page and limit', async () => {
      await service.findPending()

      expect(serviceSchema.findAndCountAll).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { status: ServiceStatus.PENDING },
          limit: 10,
          offset: 0,
          order: [['createdAt', 'DESC']],
        }),
      )
    })

    it('derives the offset from the page and limit', async () => {
      await service.findPending(3, 5)

      expect(serviceSchema.findAndCountAll).toHaveBeenCalledWith(
        expect.objectContaining({ limit: 5, offset: 10 }),
      )
    })

    it('returns the services with their pagination', async () => {
      const rows = [{ id: 's1' }]
      serviceSchema.findAndCountAll.mockResolvedValue({ rows, count: 7 })

      const result = await service.findPending(2, 5)

      expect(plain(result)).toEqual({
        success: true,
        data: rows,
        pagination: buildPagination(7, 2, 5),
      })
    })
  })

  // ───────────────────────── update ─────────────────────────
  describe('update', () => {
    let existing: FakeService

    // Everything is in place for a successful update; each test breaks one thing.
    beforeEach(() => {
      existing = makeService()
      freelancerSchema.findOne.mockResolvedValue(makeFreelancer())
      serviceSchema.findOne.mockResolvedValue(existing)
      userSchema.findAll.mockResolvedValue([{ id: 'admin-1' }])
    })

    it("throws NotFoundException when the user isn't a freelancer", async () => {
      freelancerSchema.findOne.mockResolvedValue(null)

      const error = await captureError(service.update(userId, serviceId, makeUpdateFormData()))

      expect(error).toBeInstanceOf(NotFoundException)
      expect(serviceSchema.findOne).not.toHaveBeenCalled()
    })

    it("throws NotFoundException when the service isn't the freelancer's", async () => {
      serviceSchema.findOne.mockResolvedValue(null)

      const error = await captureError(service.update(userId, serviceId, makeUpdateFormData()))

      expect(error).toBeInstanceOf(NotFoundException)
      expect(serviceSchema.findOne).toHaveBeenCalledWith({
        where: { id: serviceId, freelancerId },
      })
    })

    it('parses features and keywords from JSON and validates with the update service rule', async () => {
      await service.update(userId, serviceId, makeUpdateFormData([]))

      expect(validateSpy).toHaveBeenCalledWith(parsedBody, UpdateServiceRule)
    })

    it('throws UnprocessableEntityException when the form is invalid', async () => {
      validateSpy.mockReturnValue({
        valid: false,
        errors: [{ field: 'price', message: 'Price is invalid' }],
      })

      const error = await captureError(service.update(userId, serviceId, makeUpdateFormData()))

      expect(error).toBeInstanceOf(UnprocessableEntityException)
      expect(existing.update).not.toHaveBeenCalled()
    })

    it('throws BadRequestException when the images field is sent without a valid file', async () => {
      const error = await captureError(service.update(userId, serviceId, makeUpdateFormData([''])))

      expect(error).toBeInstanceOf(BadRequestException)
      expect(existing.update).not.toHaveBeenCalled()
    })

    it('throws BadRequestException when more than 5 images are sent', async () => {
      const images = Array.from({ length: 6 }, (_, index) => makeImage(`image-${index}.png`))

      const error = await captureError(
        service.update(userId, serviceId, makeUpdateFormData(images)),
      )

      expect(error).toBeInstanceOf(BadRequestException)
      expect(uploadSpy).not.toHaveBeenCalled()
    })

    it('updates only the defined fields and sends the service back to review', async () => {
      validateSpy.mockReturnValue({
        valid: true,
        errors: [],
        data: { title: 'New title', price: undefined },
      })

      await service.update(userId, serviceId, makeUpdateFormData([]))

      expect(existing.update).toHaveBeenCalledTimes(1)

      const [values] = existing.update.mock.calls[0] ?? []

      expect(values).toEqual({
        title: 'New title',
        status: ServiceStatus.PENDING,
        reason: null,
      })
      expect(values).not.toHaveProperty('price')
      expect(uploadSpy).not.toHaveBeenCalled()
      expect(destroyImageSpy).not.toHaveBeenCalled()
    })

    it('uploads the new images to the services folder and saves them on the service', async () => {
      validateSpy.mockReturnValue({ valid: true, errors: [], data: { title: 'New title' } })

      await service.update(
        userId,
        serviceId,
        makeUpdateFormData([makeImage('a.png'), makeImage('b.png')]),
      )

      expect(uploadSpy).toHaveBeenCalledTimes(2)
      expect(uploadSpy).toHaveBeenCalledWith(expect.objectContaining({ name: 'a.png' }), 'services')
      expect(existing.update).toHaveBeenCalledWith({
        title: 'New title',
        images: [
          { url: 'https://cdn.test/a.png', publicId: 'public-a.png' },
          { url: 'https://cdn.test/b.png', publicId: 'public-b.png' },
        ],
        status: ServiceStatus.PENDING,
        reason: null,
      })
    })

    it('notifies every admin that the service is waiting for review', async () => {
      await service.update(userId, serviceId, makeUpdateFormData([]))

      expect(userSchema.findAll).toHaveBeenCalledWith({ where: { role: UserRole.ADMIN } })
      expect(notificationsService.create).toHaveBeenCalledWith({
        senderId: userId,
        receiverId: 'admin-1',
        targetId: serviceId,
        type: NotificationType.SERVICE_REVIEW,
        message: 'A new service is waiting for your review.',
        link: '/admin',
      })
    })

    it('returns the updated service', async () => {
      const result = await service.update(userId, serviceId, makeUpdateFormData([]))

      expect(plain(result)).toEqual({
        success: true,
        message: 'Service updated successfully',
        data: existing,
      })
    })

    it('deletes the new images and rethrows when updating the service fails', async () => {
      existing.update.mockRejectedValue(new Error('boom'))

      await expect(
        service.update(
          userId,
          serviceId,
          makeUpdateFormData([makeImage('a.png'), makeImage('b.png')]),
        ),
      ).rejects.toThrow('boom')

      expect(destroyImageSpy).toHaveBeenCalledTimes(2)
      expect(destroyImageSpy).toHaveBeenCalledWith('public-a.png')
      expect(destroyImageSpy).toHaveBeenCalledWith('public-b.png')
    })

    it.todo(
      'deletes the replaced images from Cloudinary (service.images is already the new set after update(), so nothing is deleted today)',
    )

    it.todo(
      'keeps the new images when notifying the admins fails after the service was updated (they are deleted while the service uses them)',
    )
  })

  // ───────────────────────── updateStatus ─────────────────────────
  describe('updateStatus', () => {
    const rejectionReason = 'Low quality'

    it("throws NotFoundException when the service doesn't exist", async () => {
      serviceSchema.findByPk.mockResolvedValue(null)

      const error = await captureError(
        service.updateStatus(adminId, serviceId, ServiceStatus.PUBLISHED, ''),
      )

      expect(error).toBeInstanceOf(NotFoundException)
      expect(serviceSchema.findByPk).toHaveBeenCalledWith(serviceId)
    })

    it('validates the status and the reason with the update status rule', async () => {
      serviceSchema.findByPk.mockResolvedValue(makeService({ status: ServiceStatus.PENDING }))

      await service.updateStatus(adminId, serviceId, ServiceStatus.REJECTED, rejectionReason)

      expect(validateSpy).toHaveBeenCalledWith(
        { status: ServiceStatus.REJECTED, reason: rejectionReason },
        UpdateServiceStatusRule,
      )
    })

    it('throws UnprocessableEntityException when the validation fails', async () => {
      const found = makeService()
      serviceSchema.findByPk.mockResolvedValue(found)
      validateSpy.mockReturnValue({
        valid: false,
        errors: [{ field: 'status', message: 'Status is invalid' }],
      })

      const error = await captureError(
        service.updateStatus(adminId, serviceId, ServiceStatus.PUBLISHED, ''),
      )

      expect(error).toBeInstanceOf(UnprocessableEntityException)
      expect(found.save).not.toHaveBeenCalled()
    })

    it('throws BadRequestException when the service already has that status', async () => {
      const found = makeService({ status: ServiceStatus.PUBLISHED })
      serviceSchema.findByPk.mockResolvedValue(found)

      const error = await captureError(
        service.updateStatus(adminId, serviceId, ServiceStatus.PUBLISHED, ''),
      )

      expect(error).toBeInstanceOf(BadRequestException)
      expect(found.save).not.toHaveBeenCalled()
    })

    it('throws BadRequestException when rejecting without a reason', async () => {
      const found = makeService({ status: ServiceStatus.PENDING })
      serviceSchema.findByPk.mockResolvedValue(found)

      const error = await captureError(
        service.updateStatus(adminId, serviceId, ServiceStatus.REJECTED, ''),
      )

      expect(error).toBeInstanceOf(BadRequestException)
      expect(found.save).not.toHaveBeenCalled()
    })

    it('publishes the service, clears the reason and notifies the freelancer', async () => {
      const found = makeService({ status: ServiceStatus.PENDING, reason: 'Old reason' })
      serviceSchema.findByPk.mockResolvedValue(found)
      freelancerSchema.findByPk.mockResolvedValue(makeFreelancer({ userId: 'freelancer-user-1' }))

      const result = await service.updateStatus(adminId, serviceId, ServiceStatus.PUBLISHED, '')

      expect(found.status).toBe(ServiceStatus.PUBLISHED)
      expect(found.reason).toBeNull()
      expect(found.save).toHaveBeenCalledTimes(1)
      expect(freelancerSchema.findByPk).toHaveBeenCalledWith(freelancerId)
      expect(notificationsService.create).toHaveBeenCalledWith({
        senderId: adminId,
        receiverId: 'freelancer-user-1',
        targetId: serviceId,
        type: NotificationType.SERVICE_APPROVED,
        message: 'Your service has been approved and published.',
        link: '/services/status',
      })
      expect(plain(result)).toEqual({
        success: true,
        message: 'Service status updated successfully.',
        data: found,
      })
    })

    it('rejects the service with the reason and notifies the freelancer', async () => {
      const found = makeService({ status: ServiceStatus.PENDING })
      serviceSchema.findByPk.mockResolvedValue(found)
      freelancerSchema.findByPk.mockResolvedValue(makeFreelancer({ userId: 'freelancer-user-1' }))

      await service.updateStatus(adminId, serviceId, ServiceStatus.REJECTED, rejectionReason)

      expect(found.status).toBe(ServiceStatus.REJECTED)
      expect(found.reason).toBe(rejectionReason)
      expect(found.save).toHaveBeenCalledTimes(1)
      expect(notificationsService.create).toHaveBeenCalledWith({
        senderId: adminId,
        receiverId: 'freelancer-user-1',
        targetId: serviceId,
        type: NotificationType.SERVICE_REJECTED,
        message: `Your service has been rejected. Reason: ${rejectionReason}`,
        link: '/services/status',
      })
    })

    it("still succeeds without a notification when the freelancer doesn't exist", async () => {
      serviceSchema.findByPk.mockResolvedValue(makeService({ status: ServiceStatus.PENDING }))
      freelancerSchema.findByPk.mockResolvedValue(null)

      const result = await service.updateStatus(adminId, serviceId, ServiceStatus.PUBLISHED, '')

      expect(notificationsService.create).not.toHaveBeenCalled()
      expect(plain(result)).toMatchObject({ success: true })
    })
  })

  // ───────────────────────── delete ─────────────────────────
  describe('delete', () => {
    const owner = makeUser(
      Object.values(UserRole).find((role) => role !== UserRole.ADMIN) as UserRole,
    )
    const admin = makeUser(UserRole.ADMIN)

    // Unlike the other methods, a missing service is returned, not thrown.
    it("returns an error object (it doesn't throw) when the service doesn't exist", async () => {
      serviceSchema.findByPk.mockResolvedValue(null)

      const result = await service.delete(owner, serviceId)

      expect(serviceSchema.findByPk).toHaveBeenCalledWith(serviceId)
      expect(plain(result)).toEqual({
        error: true,
        statusCode: 404,
        message: 'Service not found.',
      })
    })

    it('throws BadRequestException when the service is pending review', async () => {
      const found = makeService({ status: ServiceStatus.PENDING })
      serviceSchema.findByPk.mockResolvedValue(found)

      const error = await captureError(service.delete(admin, serviceId))

      expect(error).toBeInstanceOf(BadRequestException)
      expect(found.destroy).not.toHaveBeenCalled()
    })

    it("throws NotFoundException when a non-admin user isn't a freelancer", async () => {
      serviceSchema.findByPk.mockResolvedValue(makeService())
      freelancerSchema.findOne.mockResolvedValue(null)

      const error = await captureError(service.delete(owner, serviceId))

      expect(error).toBeInstanceOf(NotFoundException)
      expect(freelancerSchema.findOne).toHaveBeenCalledWith({ where: { userId } })
    })

    it('throws ForbiddenException when the service belongs to another freelancer', async () => {
      const found = makeService({ freelancerId: 'other-freelancer' })
      serviceSchema.findByPk.mockResolvedValue(found)
      freelancerSchema.findOne.mockResolvedValue(makeFreelancer())

      const error = await captureError(service.delete(owner, serviceId))

      expect(error).toBeInstanceOf(ForbiddenException)
      expect(found.destroy).not.toHaveBeenCalled()
      expect(destroyImageSpy).not.toHaveBeenCalled()
    })

    it('deletes the images and the service of its owner', async () => {
      const found = makeService({
        images: [
          { url: 'a.png', publicId: 'image-a' },
          { url: 'b.png', publicId: 'image-b' },
        ],
      })
      serviceSchema.findByPk.mockResolvedValue(found)
      freelancerSchema.findOne.mockResolvedValue(makeFreelancer())

      const result = await service.delete(owner, serviceId)

      expect(destroyImageSpy).toHaveBeenCalledTimes(2)
      expect(destroyImageSpy).toHaveBeenCalledWith('image-a')
      expect(destroyImageSpy).toHaveBeenCalledWith('image-b')
      expect(found.destroy).toHaveBeenCalledTimes(1)
      expect(plain(result)).toEqual({
        success: true,
        message: 'Service deleted successfully.',
      })
    })

    it('lets an admin delete any service without looking for a freelancer', async () => {
      const found = makeService({ freelancerId: 'other-freelancer' })
      serviceSchema.findByPk.mockResolvedValue(found)

      const result = await service.delete(admin, serviceId)

      expect(freelancerSchema.findOne).not.toHaveBeenCalled()
      expect(found.destroy).toHaveBeenCalledTimes(1)
      expect(plain(result)).toMatchObject({ success: true })
    })

    it.todo(
      'throws NotFoundException when the service does not exist (today it returns { error: true, statusCode: 404 }, so the controller answers 200 with success: undefined)',
    )
  })
})
