import { afterEach, beforeEach, describe, expect, it, mock, spyOn, type Mock } from 'bun:test'
import { Validator, type ContextHandler } from 'lykosjs'
import { UserRole } from '../../users/schemas/enums/users.enum'
import type { AuthenticationUser } from '../../users/schemas/user.schema'
import type { AuthService, LoginBody, RegisterBody } from '../auth.service'
import { AuthController } from '../auth.controller'
import { RegisterRule } from '../rules/register.rule'
import { LoginRule } from '../rules/login.rule'

// ───────────────────────── types ─────────────────────────

type HandlerCtx = Parameters<ContextHandler>[0]
type HandlerReply = Parameters<ContextHandler>[1]

interface FakeCtx {
  json: Mock<() => Promise<unknown>>
  user?: AuthenticationUser
}

interface FakeReply {
  OK: Mock<(body: unknown) => unknown>
  UnprocessableContent: Mock<(body: unknown) => unknown>
}

interface FakeAuthService {
  register: Mock<(body: unknown, ctx: unknown) => Promise<unknown>>
  login: Mock<(body: unknown, ctx: unknown) => Promise<unknown>>
  logout: Mock<(ctx: unknown) => Promise<unknown>>
  me: Mock<(user: AuthenticationUser) => Promise<{ success: boolean; data?: unknown }>>
  refreshToken: Mock<(ctx: unknown) => Promise<unknown>>
}

// ───────────────────────── fixtures ─────────────────────────

const registerBody = {
  firstName: 'Zen',
  lastName: 'Allaham',
  email: 'zen@example.com',
  password: 'Password123!',
  role: UserRole.FREELANCER,
} as unknown as RegisterBody

const loginBody = {
  email: 'zen@example.com',
  password: 'Password123!',
} as unknown as LoginBody

const currentUser = {
  id: 1,
  firstName: 'Zen',
  lastName: 'Allaham',
  email: 'zen@example.com',
  role: UserRole.FREELANCER,
  isActive: true,
} as unknown as AuthenticationUser

const serviceResult = {
  success: true,
  message: 'Operation successful',
  data: { id: 1, email: 'zen@example.com' },
}

const makeCtx = (): FakeCtx => ({
  json: mock(async (): Promise<unknown> => ({})),
  user: currentUser,
})

const makeReply = (): FakeReply => ({
  OK: mock((body: unknown) => ({ status: 200, body })),
  UnprocessableContent: mock((body: unknown) => ({ status: 422, body })),
})

const run = (handler: ContextHandler, ctx: FakeCtx, reply: FakeReply) =>
  handler(ctx as unknown as HandlerCtx, reply as unknown as HandlerReply)

// ───────────────────────── tests ─────────────────────────

describe('AuthController', () => {
  let controller: AuthController
  let authService: FakeAuthService
  let ctx: FakeCtx
  let reply: FakeReply
  let validateSpy: Mock<(...args: unknown[]) => unknown>

  beforeEach(() => {
    authService = {
      register: mock(async () => serviceResult),
      login: mock(async () => serviceResult),
      logout: mock(async () => serviceResult),
      me: mock(async () => serviceResult),
      refreshToken: mock(async () => serviceResult),
    }

    ctx = makeCtx()
    reply = makeReply()

    validateSpy = spyOn(Validator, 'validate') as unknown as Mock<(...args: unknown[]) => unknown>

    controller = new AuthController(authService as unknown as AuthService)
  })

  afterEach(() => {
    mock.restore()
  })

  // ───────────────────────── register ─────────────────────────

  describe('register', () => {
    it('validates the body and passes validation.data to the service', async () => {
      const validatedData = { ...registerBody, email: 'zen@example.com' }

      ctx.json.mockResolvedValue(registerBody)
      validateSpy.mockReturnValue({ valid: true, data: validatedData })

      const result = await run(controller.register, ctx, reply)

      expect(ctx.json).toHaveBeenCalledTimes(1)
      expect(validateSpy).toHaveBeenCalledWith({ ...registerBody }, RegisterRule)
      expect(authService.register).toHaveBeenCalledTimes(1)
      expect(authService.register).toHaveBeenCalledWith(validatedData, ctx)
      expect(result as unknown).toEqual(serviceResult)
      expect(reply.UnprocessableContent).not.toHaveBeenCalled()
    })

    it('returns 422 and does not call the service when validation fails', async () => {
      const errors = { email: ['Invalid email'] }

      ctx.json.mockResolvedValue({ email: 'bad' })
      validateSpy.mockReturnValue({ valid: false, errors })

      const result = await run(controller.register, ctx, reply)

      expect(reply.UnprocessableContent).toHaveBeenCalledWith({
        success: false,
        message: 'Validation failed',
        errors,
      })
      expect(result as unknown).toEqual({
        status: 422,
        body: { success: false, message: 'Validation failed', errors },
      })
      expect(authService.register).not.toHaveBeenCalled()
    })

    it('returns whatever the service returns, including error results', async () => {
      const errorResult = { error: true, statusCode: 400, message: 'Email already exists' }

      ctx.json.mockResolvedValue(registerBody)
      validateSpy.mockReturnValue({ valid: true, data: registerBody })
      authService.register.mockResolvedValue(errorResult)

      const result = await run(controller.register, ctx, reply)

      expect(result as unknown).toEqual(errorResult)
    })

    it('propagates service exceptions', async () => {
      ctx.json.mockResolvedValue(registerBody)
      validateSpy.mockReturnValue({ valid: true, data: registerBody })
      authService.register.mockRejectedValue(new Error('boom'))

      expect(run(controller.register, ctx, reply)).rejects.toThrow('boom')
    })
  })

  // ───────────────────────── login ─────────────────────────

  describe('login', () => {
    it('validates the body and passes the original body to the service', async () => {
      ctx.json.mockResolvedValue(loginBody)
      validateSpy.mockReturnValue({ valid: true, data: { transformed: true } })

      const result = await run(controller.login, ctx, reply)

      expect(ctx.json).toHaveBeenCalledTimes(1)
      expect(validateSpy).toHaveBeenCalledWith({ ...loginBody }, LoginRule)
      // login passes the raw body, not validation.data
      expect(authService.login).toHaveBeenCalledWith(loginBody, ctx)
      expect(result as unknown).toEqual(serviceResult)
      expect(reply.UnprocessableContent).not.toHaveBeenCalled()
    })

    it('returns 422 and does not call the service when validation fails', async () => {
      const errors = { password: ['Required'] }

      ctx.json.mockResolvedValue({ email: 'zen@example.com' })
      validateSpy.mockReturnValue({ valid: false, errors })

      const result = await run(controller.login, ctx, reply)

      expect(reply.UnprocessableContent).toHaveBeenCalledWith({
        success: false,
        message: 'Validation failed',
        errors,
      })
      expect(result as unknown).toEqual({
        status: 422,
        body: { success: false, message: 'Validation failed', errors },
      })
      expect(authService.login).not.toHaveBeenCalled()
    })

    it('returns whatever the service returns, including error results', async () => {
      const errorResult = { error: true, statusCode: 400, message: 'Invalid email or password' }

      ctx.json.mockResolvedValue(loginBody)
      validateSpy.mockReturnValue({ valid: true, data: loginBody })
      authService.login.mockResolvedValue(errorResult)

      const result = await run(controller.login, ctx, reply)

      expect(result as unknown).toEqual(errorResult)
    })
  })

  // ───────────────────────── logout ─────────────────────────

  describe('logout', () => {
    it('calls the service with ctx and returns its result', async () => {
      const logoutResult = { success: true, message: 'Logged out successfully' }
      authService.logout.mockResolvedValue(logoutResult)

      const result = await run(controller.logout, ctx, reply)

      expect(authService.logout).toHaveBeenCalledTimes(1)
      expect(authService.logout).toHaveBeenCalledWith(ctx)
      expect(result as unknown).toEqual(logoutResult)
    })
  })

  // ───────────────────────── me ─────────────────────────

  describe('me', () => {
    it('passes the authenticated user to the service and returns 200', async () => {
      const result = await run(controller.me, ctx, reply)

      expect(authService.me).toHaveBeenCalledWith(currentUser)
      expect(reply.OK).toHaveBeenCalledWith({
        success: true,
        data: serviceResult.data,
      })
      expect(result as unknown).toEqual({
        status: 200,
        body: { success: true, data: serviceResult.data },
      })
    })

    it('forwards success: false from the service', async () => {
      authService.me.mockResolvedValue({ success: false, data: undefined })

      await run(controller.me, ctx, reply)

      expect(reply.OK).toHaveBeenCalledWith({ success: false, data: undefined })
    })
  })

  // ───────────────────────── refreshToken ─────────────────────────

  describe('refreshToken', () => {
    it('calls the service with ctx and returns its result', async () => {
      const refreshResult = { success: true, message: 'Access token refreshed successfully' }
      authService.refreshToken.mockResolvedValue(refreshResult)

      const result = await run(controller.refreshToken, ctx, reply)

      expect(authService.refreshToken).toHaveBeenCalledTimes(1)
      expect(authService.refreshToken).toHaveBeenCalledWith(ctx)
      expect(result as unknown).toEqual(refreshResult)
    })

    it('returns error results from the service untouched', async () => {
      const errorResult = { error: true, message: 'You are not authenticated' }
      authService.refreshToken.mockResolvedValue(errorResult)

      const result = await run(controller.refreshToken, ctx, reply)

      expect(result as unknown).toEqual(errorResult)
    })
  })
})