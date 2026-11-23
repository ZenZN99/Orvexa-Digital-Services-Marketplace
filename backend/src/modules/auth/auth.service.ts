import { CookieManager, type SameSite } from '@lykosjs/cookie'
import { sanitizeUser } from '../../utilities/sanitize-user'
import type { FreelancerSchema } from '../freelancers/schemas/freelancer.schema'
import type { UserProfileSchema } from '../user-profiles/schemas/user-profile.schema'
import type { UserVerificationSchema } from '../user-verifications/schemas/user-verification.schema'
import { UserRole } from '../users/schemas/enums/users.enum'
import type { AuthenticationUser, UserSchema } from '../users/schemas/user.schema'
import { BadRequestException, UnauthorizedException, type Context } from 'lykosjs'
import bcrypt from 'bcryptjs'
import { JobTitle } from '../freelancers/schemas/enums/freelancers.enum'
import jwt from '../../config/token/token'

export interface RegisterBody {
  firstName: string
  lastName: string
  email: string
  password: string
  role: UserRole
}

export interface LoginBody {
  email: string
  password: string
}

export class AuthService {
  constructor(
    private readonly userSchema: typeof UserSchema,
    private readonly userProfileSchema: typeof UserProfileSchema,
    private readonly freelancerSchema: typeof FreelancerSchema,
    private readonly userVerificationSchema: typeof UserVerificationSchema,
  ) {}

  private getCookieOptions(isLogout = false) {
    return {
      httpOnly: true,
      secure: false, // production : true // localhost: false
      sameSite: 'lax' as SameSite, // production : none // localhost: lax
      maxAge: isLogout ? 0 : 365 * 24 * 60 * 60 * 1000,
    }
  }

  private getRefreshCookieOptions() {
    return {
      httpOnly: true,
      secure: false, // production : true // localhost: false
      sameSite: 'lax' as SameSite, // production : none // localhost: lax
      path: '/',
      maxAge: 30 * 24 * 60 * 60 * 1000,
    }
  }

  async register(body: RegisterBody, ctx: Context) {
    const { firstName, lastName, email, password, role } = body

    const exisitng = await this.userSchema.findOne({ where: { email } })

    if (exisitng) {
      throw new BadRequestException({
        success: false,
        message: 'Unable to complete registration',
      })
    }

    const hashed = await bcrypt.hash(password, 12)

    const newUser = await this.userSchema.create({
      firstName,
      lastName,
      email,
      password: hashed,
      role: role ?? UserRole.FREELANCER,
      isActive: true,
      balance: 0,
      frozenBalance: 0,
      lastLoginAt: new Date(),
    })

    await this.userProfileSchema.create({
      userId: newUser.id,
      avatar: {
        url: 'https://res.cloudinary.com/dgagbheuj/image/upload/v1763194734/avatar-default-image_yc4xy4.jpg',
        publicId: '',
      },
      cover: {
        url: 'https://res.cloudinary.com/dgagbheuj/image/upload/v1763194811/cover-default-image_uunwq6.jpg',
        publicId: '',
      },
      bio: 'No bio yet.',
    })

    if (newUser.role === UserRole.FREELANCER) {
      await this.freelancerSchema.create({
        userId: newUser.id,
        jobTitle: JobTitle.NO_JOB_TITLE,
        about: 'No about yet.',
        skills: [],
        website: null,
        completedOrders: 0,
        ratingCount: 0,
        ratingAverage: 0,
      })
    }

    const { accessToken, refreshToken } = jwt.signPair({
      id: newUser.id,
      role: newUser.role,
      isActive: newUser.isActive,
    })

    jwt.assertAccessToken(accessToken)
    jwt.assertRefreshToken(refreshToken)

    newUser.refreshToken = await bcrypt.hash(refreshToken, 12)
    await newUser.save()

    const cookies = CookieManager.fromRequest(ctx.request)

    cookies.set('token', accessToken, this.getCookieOptions())
    cookies.set('refreshToken', refreshToken, this.getRefreshCookieOptions())

    const safeUser = sanitizeUser(newUser)

    const response = new Response(
      JSON.stringify({
        success: true,
        message: 'Account created successfully',
        data: safeUser,
      }),
      {
        status: 201,
        headers: {
          'Content-Type': 'application/json',
        },
      },
    )

    return cookies.applyTo(response)
  }

  async login(body: LoginBody, ctx: Context) {
    const { email, password } = body

    const user = await this.userSchema.findOne({ where: { email } })

    if (!user) {
      throw new BadRequestException({
        success: false,
        message: 'Invalid email or password',
      })
    }

    const isPasswordValid = await bcrypt.compare(password, user.password)

    if (!isPasswordValid) {
      throw new BadRequestException({
        success: false,
        message: 'Invalid email or password',
      })
    }

    const { accessToken, refreshToken } = jwt.signPair({
      id: user.id,
      role: user.role,
      isActive: user.isActive,
    })

    jwt.assertAccessToken(accessToken)
    jwt.assertRefreshToken(refreshToken)
    user.refreshToken = await bcrypt.hash(refreshToken, 12)

    user.lastLoginAt = new Date()
    await user.save()

    const cookies = CookieManager.fromRequest(ctx.request)

    cookies.set('token', accessToken, this.getCookieOptions())
    cookies.set('refreshToken', refreshToken, this.getRefreshCookieOptions())

    const response = new Response(
      JSON.stringify({
        success: true,
        message: 'Logged in successfully',
        data: user,
      }),
      {
        status: 200,
        headers: {
          'Content-Type': 'application/json',
        },
      },
    )

    return cookies.applyTo(response)
  }

  async logout(ctx: Context) {
    const cookies = CookieManager.fromRequest(ctx.request)

    cookies.delete('token', this.getCookieOptions(true))
    cookies.delete('refreshToken', this.getRefreshCookieOptions())

    const response = new Response(
      JSON.stringify({
        success: true,
        message: 'Logged out successfully',
      }),
      {
        status: 200,
        headers: {
          'Content-Type': 'application/json',
        },
      },
    )

    return cookies.applyTo(response)
  }

  async me(currentUser: AuthenticationUser) {
    const user = await this.userSchema.findByPk(currentUser.id)

    if (!user) {
      throw new UnauthorizedException({
        success: false,
        message: 'User not found',
      })
    }

    const profile = await this.userProfileSchema.findOne({
      where: {
        userId: user.id,
      },
      attributes: ['id', 'avatar', 'cover', 'bio'],
    })

    const verification = await this.userVerificationSchema.findOne({
      where: {
        userId: user.id,
      },
      attributes: ['id', 'status', 'submittedAt', 'rejectionReason'],
    })

    return {
      success: true,
      data: {
        ...sanitizeUser(user),
        profile,
        verification,
      },
    }
  }
  async refreshToken(ctx: Context) {
    const cookies = CookieManager.fromRequest(ctx.request)

    const refreshToken = cookies.get('refreshToken')

    if (!refreshToken) {
      throw new UnauthorizedException({
        success: false,
        message: 'You are not authenticated',
      })
    }

    const payload = jwt.verifyRefreshToken(refreshToken)

    if (!payload || typeof payload.id !== 'string') {
      throw new UnauthorizedException({
        success: false,
        message: 'You are not authenticated',
      })
    }

    const user = await this.userSchema.findByPk(payload.id)

    if (!user || !user.refreshToken) {
      throw new UnauthorizedException({
        success: false,
        message: 'You are not authenticated',
      })
    }

    const valid = await bcrypt.compare(refreshToken, user.refreshToken)

    if (!valid) {
      throw new UnauthorizedException({
        success: false,
        message: 'You are not authenticated',
      })
    }

    const accessToken = jwt.signAccessToken({
      id: user.id,
      isActive: user.isActive,
      role: user.role,
    })

    cookies.set('token', accessToken, this.getCookieOptions())

    const response = new Response(
      JSON.stringify({
        success: true,
        message: 'Access token refreshed successfully',
      }),
      {
        status: 200,
        headers: {
          'Content-Type': 'application/json',
        },
      },
    )

    return cookies.applyTo(response)
  }
}
