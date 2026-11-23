import { beforeEach, describe, expect, it, mock, type Mock } from 'bun:test'
import type { ContextHandler } from 'lykosjs'
import type { AuthenticationUser } from '../../users/schemas/user.schema'
import { ServiceStatus } from '../schemas/enums/service.enum'
import { ServicesController } from '../services.controller'
import type { ServicesService } from '../services.service'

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

type Action = Promise<{ success: boolean; message: string; data: unknown }>
type Paged = Promise<{ success: boolean; data: unknown[]; pagination: unknown }>
type List = Promise<{ success: boolean; data: unknown }>

interface FakeServicesService {
  create: Mock<(userId: string, formData: FormData) => Action>
  findAll: Mock<(page?: number, limit?: number, offset?: number) => Paged>
  findMe: Mock<(userId: string) => List>
  findByFreelancer: Mock<(userId: string) => List>
  findOne: Mock<(serviceId: string) => List>
  findPending: Mock<(page?: number, limit?: number, offset?: number) => Paged>
  update: Mock<(userId: string, serviceId: string, formData: FormData) => Action>
  updateStatus: Mock<
    (adminId: string, serviceId: string, status: ServiceStatus, reason: string) => Action
  >
  delete: Mock<
    (
      currentUser: AuthenticationUser,
      serviceId: string,
    ) => Promise<{ success: boolean; message: string }>
  >
}

// ───────────────────────── helpers ─────────────────────────

const serviceId = 'service-1'

const currentUser = { id: 'user-1' } as unknown as AuthenticationUser

const makeCtx = (
  options: {
    params?: Record<string, string>
    query?: URLSearchParams
    body?: unknown
    formData?: FormData
  } = {},
) => {
  const formData = options.formData ?? new FormData()
  const json = mock(async (): Promise<unknown> => options.body)
  const readFormData = mock(async (): Promise<FormData> => formData)

  const ctx = {
    user: currentUser,
    params: options.params ?? {},
    query: options.query ?? new URLSearchParams(),
    json,
    formData: readFormData,
  }

  return { ctx, json, readFormData, formData }
}

const tagged = (type: string) => mock((payload: unknown): Tagged => ({ type, payload }))

const asTagged = (result: unknown): Tagged => result as Tagged

const run = (handler: ContextHandler, ctx: object, reply: FakeReply) =>
  handler(ctx as unknown as HandlerCtx, reply as unknown as HandlerReply)

const badRequest = (message: string) => ({
  type: 'bad-request',
  payload: { success: false, message },
})

const pageQuery = () => new URLSearchParams({ page: '2', limit: '5' })

// ───────────────────────── tests ─────────────────────────

describe('ServicesController', () => {
  let servicesService: FakeServicesService
  let reply: FakeReply
  let controller: ServicesController

  beforeEach(() => {
    servicesService = {
      create: mock(async () => ({ success: true, message: 'created', data: null as unknown })),
      findAll: mock(async () => ({
        success: true,
        data: [] as unknown[],
        pagination: {} as unknown,
      })),
      findMe: mock(async () => ({ success: true, data: [] as unknown })),
      findByFreelancer: mock(async () => ({ success: true, data: [] as unknown })),
      findOne: mock(async () => ({ success: true, data: null as unknown })),
      findPending: mock(async () => ({
        success: true,
        data: [] as unknown[],
        pagination: {} as unknown,
      })),
      update: mock(async () => ({ success: true, message: 'updated', data: null as unknown })),
      updateStatus: mock(async () => ({
        success: true,
        message: 'status updated',
        data: null as unknown,
      })),
      delete: mock(async () => ({ success: true, message: 'deleted' })),
    }

    reply = {
      OK: tagged('ok'),
      Created: tagged('created'),
      BadRequest: tagged('bad-request'),
    }

    controller = new ServicesController(servicesService as unknown as ServicesService)
  })

  // ───────────────────────── create ─────────────────────────
  describe('create', () => {
    it('passes the user and the form data to the service', async () => {
      const { ctx, readFormData, formData } = makeCtx()

      await run(controller.create, ctx, reply)

      expect(readFormData).toHaveBeenCalledTimes(1)
      expect(servicesService.create).toHaveBeenCalledWith(currentUser.id, formData)
    })

    it('returns 201 with the created service', async () => {
      const data = { id: serviceId }
      servicesService.create.mockResolvedValue({
        success: true,
        message: 'Service created successfully',
        data,
      })

      const result = await run(controller.create, makeCtx().ctx, reply)

      expect(reply.Created).toHaveBeenCalledWith({
        success: true,
        message: 'Service created successfully',
        data,
      })
      expect(asTagged(result)).toEqual({
        type: 'created',
        payload: { success: true, message: 'Service created successfully', data },
      })
    })

    it('propagates service exceptions without replying', async () => {
      servicesService.create.mockRejectedValue(new Error('Freelancer not found'))

      expect(run(controller.create, makeCtx().ctx, reply)).rejects.toThrow('Freelancer not found')
      expect(reply.Created).not.toHaveBeenCalled()
    })
  })

  // ───────────────────────── findAll ─────────────────────────
  describe('findAll', () => {
    it('passes the request pagination to the service and returns it with the services', async () => {
      const data = [{ id: serviceId }]
      const pagination = { total: 1, page: 2, limit: 5 }
      servicesService.findAll.mockResolvedValue({ success: true, data, pagination })

      const result = await run(controller.findAll, makeCtx({ query: pageQuery() }).ctx, reply)

      expect(servicesService.findAll).toHaveBeenCalledWith(2, 5, 5)
      expect(asTagged(result)).toEqual({
        type: 'ok',
        payload: { success: true, data: { services: data, pagination } },
      })
    })
  })

  // ───────────────────────── findMe ─────────────────────────
  describe('findMe', () => {
    it("returns the current freelancer's services", async () => {
      const data = [{ id: serviceId }]
      servicesService.findMe.mockResolvedValue({ success: true, data })

      const result = await run(controller.findMe, makeCtx().ctx, reply)

      expect(servicesService.findMe).toHaveBeenCalledWith(currentUser.id)
      expect(asTagged(result)).toEqual({ type: 'ok', payload: { success: true, data } })
    })

    it('propagates service exceptions without replying', async () => {
      servicesService.findMe.mockRejectedValue(new Error('Freelancer not found'))

      expect(run(controller.findMe, makeCtx().ctx, reply)).rejects.toThrow('Freelancer not found')
      expect(reply.OK).not.toHaveBeenCalled()
    })
  })

  // ───────────────────────── findByFreelancer ─────────────────────────
  describe('findByFreelancer', () => {
    const freelancerUserId = 'freelancer-user-1'

    it('returns 400 when the user id is missing', async () => {
      const result = await run(controller.findByFreelancer, makeCtx().ctx, reply)

      expect(asTagged(result)).toEqual(badRequest('User ID is required'))
      expect(servicesService.findByFreelancer).not.toHaveBeenCalled()
    })

    it('asks the service for the services of the user in the URL', async () => {
      await run(
        controller.findByFreelancer,
        makeCtx({ params: { userId: freelancerUserId } }).ctx,
        reply,
      )

      expect(servicesService.findByFreelancer).toHaveBeenCalledWith(freelancerUserId)
      expect(servicesService.findMe).not.toHaveBeenCalled()
    })

    it("returns the freelancer's services", async () => {
      const data = [{ id: serviceId }]
      servicesService.findByFreelancer.mockResolvedValue({ success: true, data })

      const result = await run(
        controller.findByFreelancer,
        makeCtx({ params: { userId: freelancerUserId } }).ctx,
        reply,
      )

      expect(asTagged(result)).toEqual({ type: 'ok', payload: { success: true, data } })
    })

    it('propagates service exceptions without replying', async () => {
      servicesService.findByFreelancer.mockRejectedValue(new Error('Freelancer not found'))

      expect(
        run(controller.findByFreelancer, makeCtx({ params: { userId: 'u' } }).ctx, reply),
      ).rejects.toThrow('Freelancer not found')
      expect(reply.OK).not.toHaveBeenCalled()
    })
  })

  // ───────────────────────── findOne ─────────────────────────
  describe('findOne', () => {
    it('returns 400 when the service id is missing', async () => {
      const result = await run(controller.findOne, makeCtx().ctx, reply)

      expect(asTagged(result)).toEqual(badRequest('Service ID is required'))
      expect(servicesService.findOne).not.toHaveBeenCalled()
    })

    it('returns the service on success', async () => {
      const data = { id: serviceId }
      servicesService.findOne.mockResolvedValue({ success: true, data })

      const result = await run(controller.findOne, makeCtx({ params: { serviceId } }).ctx, reply)

      expect(servicesService.findOne).toHaveBeenCalledWith(serviceId)
      expect(asTagged(result)).toEqual({ type: 'ok', payload: { success: true, data } })
    })

    it('propagates service exceptions without replying', async () => {
      servicesService.findOne.mockRejectedValue(new Error('Service not found'))

      expect(
        run(controller.findOne, makeCtx({ params: { serviceId } }).ctx, reply),
      ).rejects.toThrow('Service not found')
      expect(reply.OK).not.toHaveBeenCalled()
    })
  })

  // ───────────────────────── findPending ─────────────────────────
  describe('findPending', () => {
    it('passes the request pagination to the service and returns it with the services', async () => {
      const data = [{ id: serviceId }]
      const pagination = { total: 1, page: 2, limit: 5 }
      servicesService.findPending.mockResolvedValue({ success: true, data, pagination })

      const result = await run(controller.findPending, makeCtx({ query: pageQuery() }).ctx, reply)

      expect(servicesService.findPending).toHaveBeenCalledWith(2, 5, 5)
      expect(asTagged(result)).toEqual({
        type: 'ok',
        payload: { success: true, data: { services: data, pagination } },
      })
    })
  })

  // ───────────────────────── update ─────────────────────────
  describe('update', () => {
    it('returns 400 without reading the form data when the service id is missing', async () => {
      const { ctx, readFormData } = makeCtx()

      const result = await run(controller.update, ctx, reply)

      expect(asTagged(result)).toEqual(badRequest('Service ID is required'))
      expect(readFormData).not.toHaveBeenCalled()
      expect(servicesService.update).not.toHaveBeenCalled()
    })

    it('passes the user, the service id and the form data to the service', async () => {
      const { ctx, formData } = makeCtx({ params: { serviceId } })

      await run(controller.update, ctx, reply)

      expect(servicesService.update).toHaveBeenCalledWith(currentUser.id, serviceId, formData)
    })

    it('returns 200 with the updated service', async () => {
      const data = { id: serviceId }
      servicesService.update.mockResolvedValue({
        success: true,
        message: 'Service updated successfully',
        data,
      })

      const result = await run(controller.update, makeCtx({ params: { serviceId } }).ctx, reply)

      expect(asTagged(result)).toEqual({
        type: 'ok',
        payload: { success: true, message: 'Service updated successfully', data },
      })
    })

    it('propagates service exceptions without replying', async () => {
      servicesService.update.mockRejectedValue(new Error('Validation failed'))

      expect(run(controller.update, makeCtx({ params: { serviceId } }).ctx, reply)).rejects.toThrow(
        'Validation failed',
      )
      expect(reply.OK).not.toHaveBeenCalled()
    })
  })

  // ───────────────────────── updateStatus ─────────────────────────
  describe('updateStatus', () => {
    const body = { status: ServiceStatus.REJECTED, reason: 'Low quality' }

    it('returns 400 without reading the body when the service id is missing', async () => {
      const { ctx, json } = makeCtx({ body })

      const result = await run(controller.updateStatus, ctx, reply)

      expect(asTagged(result)).toEqual(badRequest('Service ID is required'))
      expect(json).not.toHaveBeenCalled()
      expect(servicesService.updateStatus).not.toHaveBeenCalled()
    })

    it('passes the admin, the service id, the status and the reason to the service', async () => {
      const { ctx, json } = makeCtx({ params: { serviceId }, body })

      await run(controller.updateStatus, ctx, reply)

      expect(json).toHaveBeenCalledTimes(1)
      expect(servicesService.updateStatus).toHaveBeenCalledWith(
        currentUser.id,
        serviceId,
        ServiceStatus.REJECTED,
        'Low quality',
      )
    })

    it('returns 200 with the updated service', async () => {
      const data = { id: serviceId }
      servicesService.updateStatus.mockResolvedValue({
        success: true,
        message: 'Service status updated successfully.',
        data,
      })

      const result = await run(
        controller.updateStatus,
        makeCtx({ params: { serviceId }, body }).ctx,
        reply,
      )

      expect(asTagged(result)).toEqual({
        type: 'ok',
        payload: { success: true, message: 'Service status updated successfully.', data },
      })
    })

    it('propagates service exceptions without replying', async () => {
      servicesService.updateStatus.mockRejectedValue(new Error('Service already has this status.'))

      expect(
        run(controller.updateStatus, makeCtx({ params: { serviceId }, body }).ctx, reply),
      ).rejects.toThrow('Service already has this status.')
      expect(reply.OK).not.toHaveBeenCalled()
    })
  })

  // ───────────────────────── delete ─────────────────────────
  describe('delete', () => {
    it('returns 400 when the service id is missing', async () => {
      const result = await run(controller.delete, makeCtx().ctx, reply)

      expect(asTagged(result)).toEqual(badRequest('Service ID is required'))
      expect(servicesService.delete).not.toHaveBeenCalled()
    })

    it('passes the current user and the service id to the service', async () => {
      await run(controller.delete, makeCtx({ params: { serviceId } }).ctx, reply)

      expect(servicesService.delete).toHaveBeenCalledWith(currentUser, serviceId)
    })

    it('returns 200 after deleting the service', async () => {
      servicesService.delete.mockResolvedValue({
        success: true,
        message: 'Service deleted successfully.',
      })

      const result = await run(controller.delete, makeCtx({ params: { serviceId } }).ctx, reply)

      expect(asTagged(result)).toEqual({
        type: 'ok',
        payload: { success: true, message: 'Service deleted successfully.' },
      })
    })

    it('propagates service exceptions without replying', async () => {
      servicesService.delete.mockRejectedValue(
        new Error('You are not allowed to delete this service.'),
      )

      expect(run(controller.delete, makeCtx({ params: { serviceId } }).ctx, reply)).rejects.toThrow(
        'You are not allowed to delete this service.',
      )
      expect(reply.OK).not.toHaveBeenCalled()
    })

    it.todo(
      'does not reply 200 with success: undefined when the service answers { error: true, statusCode: 404 } (ServicesService.delete returns that object instead of throwing)',
    )
  })
})
