import { afterEach, beforeEach, describe, expect, it, mock, spyOn, type Mock } from 'bun:test'
import bcrypt from 'bcryptjs'
import { CookieManager } from '@lykosjs/cookie'
import { BadRequestException, UnauthorizedException, type Context } from 'lykosjs'
import jwt from '../../../config/token/token'
import { JobTitle } from '../../freelancers/schemas/enums/freelancers.enum'
import type { FreelancerSchema } from '../../freelancers/schemas/freelancer.schema'
import type { UserProfileSchema } from '../../user-profiles/schemas/user-profile.schema'
import type { UserVerificationSchema } from '../../user-verifications/schemas/user-verification.schema'
import { UserRole } from '../../users/schemas/enums/users.enum'
import type { AuthenticationUser, UserSchema } from '../../users/schemas/user.schema'
import { AuthService } from '../auth.service'

// ───────────────────────── types ─────────────────────────

type RegisterBody = Parameters<AuthService['register']>[0]
type LoginBody = Parameters<AuthService['login']>[0]
type CookieJar = ReturnType<typeof CookieManager.fromRequest>

type HashMock = Mock<(value: string, salt: number) => Promise<string>>
type CompareMock = Mock<(value: string, hash: string) => Promise<boolean>>

interface TokenPayload {
  id: string
  isActive: boolean
  role: UserRole
}

interface FakeUserData {
  id: string
  firstName: string
  lastName: string
  email: string
  password: string
  role: UserRole
  isActive: boolean
  refreshToken: string | null
  lastLoginAt: Date | null
}

interface FakeUser extends FakeUserData {
  save: Mock<() => Promise<void>>
  // mimics Sequelize's `instance.get({ plain: true })`
  get: Mock<(options?: { plain?: boolean }) => FakeUserData>
}

interface FakeUserSchema {
  findOne: Mock<(options: unknown) => Promise<FakeUser | null>>
  findByPk: Mock<(id: string) => Promise<FakeUser | null>>
  create: Mock<(data: unknown) => Promise<FakeUser>>
}

interface FakeUserProfileSchema {
  create: Mock<(data: unknown) => Promise<object>>
  findOne: Mock<(options: unknown) => Promise<object | null>>
}

interface FakeFreelancerSchema {
  create: Mock<(data: unknown) => Promise<object>>
}

interface FakeUserVerificationSchema {
  findOne: Mock<(options: unknown) => Promise<object | null>>
}

interface FakeCookies {
  set: Mock<(name: string, value: string, options: unknown) => void>
  get: Mock<(name: string) => string | undefined>
  delete: Mock<(name: string, options: unknown) => void>
  applyTo: Mock<(response: Response) => Response>
}

interface AuthResponseBody {
  success: boolean
  message: string
  data?: { id: string; email: string }
}

// ───────────────────────── helpers ─────────────────────────

// any role different from FREELANCER (so the test doesn't depend on the enum's exact keys)
const otherRole = Object.values(UserRole).find((role) => role !== UserRole.FREELANCER) as UserRole

const registerBody: RegisterBody = {
  firstName: 'Zen',
  lastName: 'Allaham',
  email: 'zen@example.com',
  password: 'Password123!',
  role: UserRole.FREELANCER,
}

const loginBody: LoginBody = {
  email: 'zen@example.com',
  password: 'Password123!',
}

const makeUser = (overrides: Partial<FakeUser> = {}): FakeUser => {
  const user: FakeUser = {
    id: 'user-1',
    firstName: 'Zen',
    lastName: 'Allaham',
    email: 'zen@example.com',
    password: 'hashed-password',
    role: UserRole.FREELANCER,
    isActive: true,
    refreshToken: null,
    lastLoginAt: null,
    save: mock(async (): Promise<void> => {}),
    // returns the current state of the user (read lazily, so changes made
    // by the service after creation are reflected), without the methods
    get: mock((_options?: { plain?: boolean }): FakeUserData => {
      const { save: _save, get: _get, ...plain } = user
      return plain
    }),
    ...overrides,
  }
  return user
}

const tokenPayloadOf = (user: FakeUser): TokenPayload => ({
  id: user.id,
  isActive: user.isActive,
  role: user.role,
})

const makeCookies = (): FakeCookies => ({
  set: mock((_name: string, _value: string, _options: unknown): void => {}),
  get: mock((_name: string): string | undefined => undefined),
  delete: mock((_name: string, _options: unknown): void => {}),
  applyTo: mock((response: Response): Response => response),
})

const asResponse = (result: unknown): Response => {
  expect(result).toBeInstanceOf(Response)
  return result as Response
}

const readJson = async <T>(response: Response): Promise<T> => (await response.json()) as T

// ───────────────────────── tests ─────────────────────────

describe('AuthService', () => {
  let service: AuthService
  let userSchema: FakeUserSchema
  let userProfileSchema: FakeUserProfileSchema
  let freelancerSchema: FakeFreelancerSchema
  let userVerificationSchema: FakeUserVerificationSchema
  let cookies: FakeCookies

  let signPairSpy: Mock<typeof jwt.signPair>
  let signAccessSpy: Mock<typeof jwt.signAccessToken>
  let assertAccessSpy: Mock<typeof jwt.assertAccessToken>
  let assertRefreshSpy: Mock<typeof jwt.assertRefreshToken>
  let verifyRefreshSpy: Mock<typeof jwt.verifyRefreshToken>
  let hashSpy: HashMock
  let compareSpy: CompareMock

  const ctx = {
    request: new Request('http://localhost/auth'),
  } as unknown as Context

  const expectUnauthorized = async (promise: Promise<unknown>): Promise<void> => {
    await expect(promise).rejects.toBeInstanceOf(UnauthorizedException)
  }

  beforeEach(() => {
    userSchema = {
      findOne: mock(async (_options: unknown): Promise<FakeUser | null> => null),
      findByPk: mock(async (_id: string): Promise<FakeUser | null> => null),
      create: mock(async (_data: unknown): Promise<FakeUser> => makeUser()),
    }
    userProfileSchema = {
      create: mock(async (_data: unknown): Promise<object> => ({})),
      findOne: mock(async (_options: unknown): Promise<object | null> => null),
    }
    freelancerSchema = {
      create: mock(async (_data: unknown): Promise<object> => ({})),
    }
    userVerificationSchema = {
      findOne: mock(async (_options: unknown): Promise<object | null> => null),
    }
    cookies = makeCookies()

    spyOn(CookieManager, 'fromRequest').mockReturnValue(cookies as unknown as CookieJar)

    // the real JwtManager is never used to sign anything in these tests
    signPairSpy = spyOn(jwt, 'signPair')
    signPairSpy.mockReturnValue({ accessToken: 'access-token', refreshToken: 'refresh-token' })
    signAccessSpy = spyOn(jwt, 'signAccessToken')
    signAccessSpy.mockReturnValue('access-token')
    assertAccessSpy = spyOn(jwt, 'assertAccessToken')
    assertAccessSpy.mockReturnValue({} as ReturnType<typeof jwt.assertAccessToken>)
    assertRefreshSpy = spyOn(jwt, 'assertRefreshToken')
    assertRefreshSpy.mockReturnValue({} as ReturnType<typeof jwt.assertRefreshToken>)
    verifyRefreshSpy = spyOn(jwt, 'verifyRefreshToken')
    verifyRefreshSpy.mockReturnValue(null)

    hashSpy = spyOn(bcrypt, 'hash') as unknown as HashMock
    hashSpy.mockResolvedValue('hashed-value')
    compareSpy = spyOn(bcrypt, 'compare') as unknown as CompareMock
    compareSpy.mockResolvedValue(true)

    service = new AuthService(
      userSchema as unknown as typeof UserSchema,
      userProfileSchema as unknown as typeof UserProfileSchema,
      freelancerSchema as unknown as typeof FreelancerSchema,
      userVerificationSchema as unknown as typeof UserVerificationSchema,
    )
  })

  afterEach(() => {
    mock.restore()
  })

  // ───────────────────────── register ─────────────────────────
  describe('register', () => {
    it('throws 400 with a generic message when the email already exists', async () => {
      userSchema.findOne.mockResolvedValue(makeUser())

      await expect(service.register(registerBody, ctx)).rejects.toBeInstanceOf(BadRequestException)

      expect(userSchema.findOne).toHaveBeenCalledWith({
        where: { email: registerBody.email },
      })
      expect(userSchema.create).not.toHaveBeenCalled()
      expect(hashSpy).not.toHaveBeenCalled()
      expect(cookies.set).not.toHaveBeenCalled()
    })

    it('creates user, profile and freelancer, then sets cookies and returns 201', async () => {
      const newUser = makeUser()
      hashSpy.mockResolvedValueOnce('hashed-password').mockResolvedValueOnce('hashed-refresh')
      userSchema.create.mockResolvedValue(newUser)

      const response = asResponse(await service.register(registerBody, ctx))

      expect(hashSpy).toHaveBeenNthCalledWith(1, registerBody.password, 12)
      expect(userSchema.create).toHaveBeenCalledWith(
        expect.objectContaining({
          firstName: 'Zen',
          lastName: 'Allaham',
          email: registerBody.email,
          password: 'hashed-password',
          role: UserRole.FREELANCER,
          isActive: true,
          balance: 0,
          frozenBalance: 0,
        }),
      )
      expect(userProfileSchema.create).toHaveBeenCalledWith(
        expect.objectContaining({ userId: newUser.id, bio: 'No bio yet.' }),
      )
      expect(freelancerSchema.create).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: newUser.id,
          jobTitle: JobTitle.NO_JOB_TITLE,
          skills: [],
          completedOrders: 0,
          ratingCount: 0,
          ratingAverage: 0,
        }),
      )

      // one token pair is signed from the id, the role and the active flag, then asserted
      expect(signPairSpy).toHaveBeenCalledWith(tokenPayloadOf(newUser))
      expect(assertAccessSpy).toHaveBeenCalledWith('access-token')
      expect(assertRefreshSpy).toHaveBeenCalledWith('refresh-token')

      // refresh token is stored hashed, never raw
      expect(hashSpy).toHaveBeenNthCalledWith(2, 'refresh-token', 12)
      expect(newUser.refreshToken).toBe('hashed-refresh')
      expect(newUser.save).toHaveBeenCalledTimes(1)

      expect(cookies.set).toHaveBeenCalledWith(
        'token',
        'access-token',
        expect.objectContaining({
          httpOnly: true,
          maxAge: 365 * 24 * 60 * 60 * 1000,
        }),
      )
      expect(cookies.set).toHaveBeenCalledWith(
        'refreshToken',
        'refresh-token',
        expect.objectContaining({
          httpOnly: true,
          path: '/',
          maxAge: 30 * 24 * 60 * 60 * 1000,
        }),
      )
      expect(cookies.applyTo).toHaveBeenCalledTimes(1)

      expect(response.status).toBe(201)
      expect(response.headers.get('Content-Type')).toBe('application/json')
      const json = await readJson<AuthResponseBody>(response)
      expect(json.success).toBe(true)
      expect(json.message).toBe('Account created successfully')
      expect(json.data?.id).toBe(newUser.id)
      expect(json.data?.email).toBe(newUser.email)
    })

    it('does not expose the password or the refresh token in the response', async () => {
      const newUser = makeUser()
      userSchema.create.mockResolvedValue(newUser)

      const response = asResponse(await service.register(registerBody, ctx))
      const json = await readJson<{ data: Record<string, unknown> }>(response)

      expect(json.data).not.toHaveProperty('password')
      expect(json.data).not.toHaveProperty('refreshToken')
    })

    it('defaults the role to FREELANCER when no role is given', async () => {
      const newUser = makeUser()
      userSchema.create.mockResolvedValue(newUser)

      await service.register({ ...registerBody, role: undefined } as unknown as RegisterBody, ctx)

      expect(userSchema.create).toHaveBeenCalledWith(
        expect.objectContaining({ role: UserRole.FREELANCER }),
      )
      expect(freelancerSchema.create).toHaveBeenCalledTimes(1)
    })

    it('does not create a freelancer record for non-freelancer roles', async () => {
      const newUser = makeUser({ role: otherRole })
      userSchema.create.mockResolvedValue(newUser)

      const response = asResponse(await service.register({ ...registerBody, role: otherRole }, ctx))

      expect(userProfileSchema.create).toHaveBeenCalledTimes(1)
      expect(freelancerSchema.create).not.toHaveBeenCalled()
      expect(signPairSpy).toHaveBeenCalledWith(expect.objectContaining({ role: otherRole }))
      expect(response.status).toBe(201)
    })
  })

  // ───────────────────────── login ─────────────────────────
  describe('login', () => {
    it('throws 400 when the user does not exist', async () => {
      userSchema.findOne.mockResolvedValue(null)

      await expect(service.login(loginBody, ctx)).rejects.toBeInstanceOf(BadRequestException)

      expect(compareSpy).not.toHaveBeenCalled()
      expect(cookies.set).not.toHaveBeenCalled()
    })

    it('throws the same 400 when the password is wrong', async () => {
      const user = makeUser()
      userSchema.findOne.mockResolvedValue(user)
      compareSpy.mockResolvedValue(false)

      await expect(service.login(loginBody, ctx)).rejects.toBeInstanceOf(BadRequestException)

      expect(compareSpy).toHaveBeenCalledWith(loginBody.password, user.password)
      expect(signPairSpy).not.toHaveBeenCalled()
      expect(user.save).not.toHaveBeenCalled()
      expect(cookies.set).not.toHaveBeenCalled()
    })

    it('logs the user in, rotates the refresh token and sets cookies', async () => {
      const user = makeUser()
      userSchema.findOne.mockResolvedValue(user)
      compareSpy.mockResolvedValue(true)
      hashSpy.mockResolvedValue('hashed-refresh')

      const before = Date.now()
      const response = asResponse(await service.login(loginBody, ctx))

      expect(userSchema.findOne).toHaveBeenCalledWith({
        where: { email: loginBody.email },
      })
      expect(signPairSpy).toHaveBeenCalledWith(tokenPayloadOf(user))
      expect(assertAccessSpy).toHaveBeenCalledWith('access-token')
      expect(assertRefreshSpy).toHaveBeenCalledWith('refresh-token')
      expect(hashSpy).toHaveBeenCalledWith('refresh-token', 12)
      expect(user.refreshToken).toBe('hashed-refresh')
      expect(user.lastLoginAt).toBeInstanceOf(Date)
      expect(user.lastLoginAt?.getTime()).toBeGreaterThanOrEqual(before)
      expect(user.save).toHaveBeenCalledTimes(1)

      expect(cookies.set).toHaveBeenCalledWith('token', 'access-token', expect.any(Object))
      expect(cookies.set).toHaveBeenCalledWith('refreshToken', 'refresh-token', expect.any(Object))
      expect(cookies.applyTo).toHaveBeenCalledTimes(1)

      expect(response.status).toBe(200)
      const json = await readJson<AuthResponseBody>(response)
      expect(json.success).toBe(true)
      expect(json.message).toBe('Logged in successfully')
      expect(json.data?.id).toBe(user.id)
    })

    it.todo(
      'returns a sanitized user without the password and the refresh token (it serializes the whole user today)',
    )
  })

  // ───────────────────────── logout ─────────────────────────
  describe('logout', () => {
    it('deletes both cookies and returns 200', async () => {
      const response = asResponse(await service.logout(ctx))

      expect(cookies.delete).toHaveBeenCalledWith('token', expect.objectContaining({ maxAge: 0 }))
      expect(cookies.delete).toHaveBeenCalledWith(
        'refreshToken',
        expect.objectContaining({ path: '/' }),
      )
      expect(cookies.applyTo).toHaveBeenCalledTimes(1)

      expect(response.status).toBe(200)
      expect(await readJson<AuthResponseBody>(response)).toEqual({
        success: true,
        message: 'Logged out successfully',
      })
    })
  })

  // ───────────────────────── me ─────────────────────────
  describe('me', () => {
    it('throws 401 when the user no longer exists', async () => {
      const currentUser = makeUser()
      userSchema.findByPk.mockResolvedValue(null)

      await expectUnauthorized(service.me(currentUser as unknown as AuthenticationUser))

      expect(userSchema.findByPk).toHaveBeenCalledWith(currentUser.id)
      expect(userProfileSchema.findOne).not.toHaveBeenCalled()
      expect(userVerificationSchema.findOne).not.toHaveBeenCalled()
    })

    it('returns the user together with profile and verification', async () => {
      const currentUser = makeUser()
      const profile = { id: 10, avatar: {}, cover: {}, bio: 'Hello' }
      const verification = {
        id: 20,
        status: 'pending',
        submittedAt: new Date(),
        rejectionReason: null,
      }
      userSchema.findByPk.mockResolvedValue(currentUser)
      userProfileSchema.findOne.mockResolvedValue(profile)
      userVerificationSchema.findOne.mockResolvedValue(verification)

      const result = await service.me(currentUser as unknown as AuthenticationUser)

      expect(userSchema.findByPk).toHaveBeenCalledWith(currentUser.id)
      expect(userProfileSchema.findOne).toHaveBeenCalledWith({
        where: { userId: currentUser.id },
        attributes: ['id', 'avatar', 'cover', 'bio'],
      })
      expect(userVerificationSchema.findOne).toHaveBeenCalledWith({
        where: { userId: currentUser.id },
        attributes: ['id', 'status', 'submittedAt', 'rejectionReason'],
      })
      expect(result.success).toBe(true)
      expect(result.data).toMatchObject({
        id: currentUser.id,
        profile,
        verification,
      })
      expect(result.data).not.toHaveProperty('password')
      expect(result.data).not.toHaveProperty('refreshToken')
    })

    it("returns null profile/verification when they don't exist", async () => {
      const currentUser = makeUser()
      userSchema.findByPk.mockResolvedValue(currentUser)

      const result = await service.me(currentUser as unknown as AuthenticationUser)

      expect(result.success).toBe(true)
      expect(result.data).toMatchObject({
        profile: null,
        verification: null,
      })
    })
  })

  // ───────────────────────── refreshToken ─────────────────────────
  describe('refreshToken', () => {
    const validPayload = { id: 'user-1' } as ReturnType<typeof jwt.verifyRefreshToken>

    it('fails when there is no refresh token cookie', async () => {
      cookies.get.mockReturnValue(undefined)

      await expectUnauthorized(service.refreshToken(ctx))

      expect(verifyRefreshSpy).not.toHaveBeenCalled()
    })

    it('fails when the refresh token is invalid', async () => {
      cookies.get.mockReturnValue('bad-token')
      verifyRefreshSpy.mockReturnValue(null)

      await expectUnauthorized(service.refreshToken(ctx))

      expect(verifyRefreshSpy).toHaveBeenCalledWith('bad-token')
      expect(userSchema.findByPk).not.toHaveBeenCalled()
    })

    it('fails when the payload id is not a string', async () => {
      cookies.get.mockReturnValue('refresh-token')
      verifyRefreshSpy.mockReturnValue({ id: 1 } as ReturnType<typeof jwt.verifyRefreshToken>)

      await expectUnauthorized(service.refreshToken(ctx))

      expect(userSchema.findByPk).not.toHaveBeenCalled()
    })

    it('fails when the user does not exist', async () => {
      cookies.get.mockReturnValue('refresh-token')
      verifyRefreshSpy.mockReturnValue(validPayload)
      userSchema.findByPk.mockResolvedValue(null)

      await expectUnauthorized(service.refreshToken(ctx))

      expect(userSchema.findByPk).toHaveBeenCalledWith('user-1')
    })

    it('fails when the user has no stored refresh token', async () => {
      cookies.get.mockReturnValue('refresh-token')
      verifyRefreshSpy.mockReturnValue(validPayload)
      userSchema.findByPk.mockResolvedValue(makeUser({ refreshToken: null }))

      await expectUnauthorized(service.refreshToken(ctx))

      expect(compareSpy).not.toHaveBeenCalled()
    })

    it("fails when the refresh token doesn't match the stored hash", async () => {
      const user = makeUser({ refreshToken: 'stored-hash' })
      cookies.get.mockReturnValue('refresh-token')
      verifyRefreshSpy.mockReturnValue(validPayload)
      userSchema.findByPk.mockResolvedValue(user)
      compareSpy.mockResolvedValue(false)

      await expectUnauthorized(service.refreshToken(ctx))

      expect(compareSpy).toHaveBeenCalledWith('refresh-token', 'stored-hash')
      expect(signAccessSpy).not.toHaveBeenCalled()
      expect(cookies.set).not.toHaveBeenCalled()
    })

    it('issues a new access token cookie on success', async () => {
      const user = makeUser({ refreshToken: 'stored-hash' })
      cookies.get.mockReturnValue('refresh-token')
      verifyRefreshSpy.mockReturnValue(validPayload)
      userSchema.findByPk.mockResolvedValue(user)
      compareSpy.mockResolvedValue(true)

      const response = asResponse(await service.refreshToken(ctx))

      expect(signAccessSpy).toHaveBeenCalledWith(tokenPayloadOf(user))
      expect(signPairSpy).not.toHaveBeenCalled()
      expect(cookies.set).toHaveBeenCalledTimes(1)
      expect(cookies.set).toHaveBeenCalledWith('token', 'access-token', expect.any(Object))
      expect(cookies.applyTo).toHaveBeenCalledTimes(1)

      expect(response.status).toBe(200)
      expect(await readJson<AuthResponseBody>(response)).toEqual({
        success: true,
        message: 'Access token refreshed successfully',
      })
    })
  })
})
