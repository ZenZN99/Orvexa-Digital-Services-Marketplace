import { afterEach, beforeEach, describe, expect, it, mock, spyOn, type Mock } from 'bun:test'
import { Validator, type ContextHandler } from 'lykosjs'
import { FreelancersController } from '../freelancers.controller'
import { JobTitle } from '../schemas/enums/freelancers.enum'
import type { FreelancerSchema } from '../schemas/freelancer.schema'
import { UpdateFreelancerRule } from '../rules/update.rule'

// ───────────────────────── types ─────────────────────────

type HandlerCtx = Parameters<ContextHandler>[0]
type HandlerReply = Parameters<ContextHandler>[1]

interface FakeFreelancer {
  id: string
  userId: string
  update: Mock<(data: Record<string, unknown>) => Promise<void>>
}

interface FakeFreelancerSchema {
  findOne: Mock<(options: unknown) => Promise<FakeFreelancer | null>>
}

interface Tagged {
  type: string
  payload: unknown
}

interface FakeReply {
  OK: Mock<(payload: unknown) => Tagged>
  NotFound: Mock<(payload: unknown) => Tagged>
  UnprocessableContent: Mock<(payload: unknown) => Tagged>
}

// ───────────────────────── helpers ─────────────────────────

const userId = 'user-1'

const makeFreelancer = (): FakeFreelancer => ({
  id: 'freelancer-1',
  userId,
  update: mock(async (_data: Record<string, unknown>): Promise<void> => {}),
})

const makeCtx = (options: { params?: { id?: string }; body?: unknown } = {}) => {
  const json = mock(async (): Promise<unknown> => options.body)
  const ctx = {
    user: { id: userId },
    params: options.params ?? {},
    json,
  }
  return { ctx, json }
}

const tagged = (type: string) => mock((payload: unknown): Tagged => ({ type, payload }))

const asTagged = (result: unknown): Tagged => result as Tagged

const run = (handler: ContextHandler, ctx: object, reply: FakeReply) =>
  handler(ctx as unknown as HandlerCtx, reply as unknown as HandlerReply)

const notFoundPayload = {
  success: false,
  message: 'Freelancer profile not found',
}

// ───────────────────────── tests ─────────────────────────

describe('FreelancersController', () => {
  let freelancerSchema: FakeFreelancerSchema
  let reply: FakeReply
  let controller: FreelancersController
  let validateSpy: Mock<(...args: unknown[]) => unknown>

  beforeEach(() => {
    freelancerSchema = {
      findOne: mock(async (_options: unknown): Promise<FakeFreelancer | null> => null),
    }
    reply = {
      OK: tagged('ok'),
      NotFound: tagged('not-found'),
      UnprocessableContent: tagged('unprocessable'),
    }

    validateSpy = spyOn(Validator, 'validate') as unknown as Mock<(...args: unknown[]) => unknown>

    controller = new FreelancersController(freelancerSchema as unknown as typeof FreelancerSchema)
  })

  afterEach(() => {
    validateSpy.mockRestore()
  })

  // ───────────────────────── findMe ─────────────────────────
  describe('findMe', () => {
    it('returns 404 when the user has no freelancer profile', async () => {
      const result = await run(controller.findMe, makeCtx().ctx, reply)

      expect(freelancerSchema.findOne).toHaveBeenCalledWith({ where: { userId } })
      expect(asTagged(result)).toEqual({ type: 'not-found', payload: notFoundPayload })
    })

    it("returns the current user's freelancer profile", async () => {
      const freelancer = makeFreelancer()
      freelancerSchema.findOne.mockResolvedValue(freelancer)

      const result = await run(controller.findMe, makeCtx().ctx, reply)

      expect(asTagged(result)).toEqual({
        type: 'ok',
        payload: { success: true, data: freelancer },
      })
    })
  })

  // ───────────────────────── findOne ─────────────────────────
  describe('findOne', () => {
    it("returns 404 when the profile doesn't exist", async () => {
      const result = await run(
        controller.findOne,
        makeCtx({ params: { id: 'other-user' } }).ctx,
        reply,
      )

      expect(freelancerSchema.findOne).toHaveBeenCalledWith({
        where: { userId: 'other-user' },
      })
      expect(asTagged(result)).toEqual({ type: 'not-found', payload: notFoundPayload })
    })

    it('returns the profile looked up by the user id param', async () => {
      const freelancer = makeFreelancer()
      freelancerSchema.findOne.mockResolvedValue(freelancer)

      const result = await run(
        controller.findOne,
        makeCtx({ params: { id: 'other-user' } }).ctx,
        reply,
      )

      expect(asTagged(result)).toEqual({
        type: 'ok',
        payload: { success: true, data: freelancer },
      })
    })
  })

  // ───────────────────────── update ─────────────────────────
  describe('update', () => {
    const body = {
      jobTitle: JobTitle.NO_JOB_TITLE,
      about: 'Backend engineer',
      skills: [],
      website: 'https://zenallaham.com',
    }

    it("returns 404 without reading the body when the profile doesn't exist", async () => {
      const { ctx, json } = makeCtx({ body })

      const result = await run(controller.update, ctx, reply)

      expect(freelancerSchema.findOne).toHaveBeenCalledWith({ where: { userId } })
      expect(json).not.toHaveBeenCalled()
      expect(asTagged(result)).toEqual({ type: 'not-found', payload: notFoundPayload })
    })

    it('returns 422 with the validation errors and does not update', async () => {
      const errors = { jobTitle: ['Invalid job title'] }
      const freelancer = makeFreelancer()
      freelancerSchema.findOne.mockResolvedValue(freelancer)
      validateSpy.mockReturnValue({ valid: false, errors })

      const result = await run(controller.update, makeCtx({ body }).ctx, reply)

      expect(validateSpy).toHaveBeenCalledWith(body, UpdateFreelancerRule)
      expect(asTagged(result)).toEqual({
        type: 'unprocessable',
        payload: { success: false, message: 'Validation failed', errors },
      })
      expect(freelancer.update).not.toHaveBeenCalled()
    })

    it('updates the profile with the validated fields only (undefined ones are dropped)', async () => {
      const freelancer = makeFreelancer()
      freelancerSchema.findOne.mockResolvedValue(freelancer)
      validateSpy.mockReturnValue({
        valid: true,
        data: {
          jobTitle: JobTitle.NO_JOB_TITLE,
          about: undefined,
          skills: [],
          website: 'https://zenallaham.com',
        },
      })

      const result = await run(controller.update, makeCtx({ body }).ctx, reply)

      expect(freelancer.update).toHaveBeenCalledTimes(1)
      const payload = freelancer.update.mock.calls[0]?.[0] ?? {}
      expect(Object.keys(payload).sort()).toEqual(['jobTitle', 'skills', 'website'])
      expect(reply.OK).toHaveBeenCalledWith({
        success: true,
        message: 'Freelancer profile updated successfully',
        data: freelancer,
      })
      expect(asTagged(result).type).toBe('ok')
    })

    it('responds with success: true after a successful update', async () => {
      const freelancer = makeFreelancer()
      freelancerSchema.findOne.mockResolvedValue(freelancer)
      validateSpy.mockReturnValue({ valid: true, data: { about: 'Hi' } })

      const result = await run(controller.update, makeCtx({ body: { about: 'Hi' } }).ctx, reply)

      expect(asTagged(result).payload).toMatchObject({ success: true })
    })
  })
})
