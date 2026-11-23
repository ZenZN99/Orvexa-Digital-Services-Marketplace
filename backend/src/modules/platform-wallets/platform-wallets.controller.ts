import type { PlatformWalletSchema } from './schemas/platform-wallet.schema'
import type { UserSchema } from '../users/schemas/user.schema'
import { UserRole } from '../users/schemas/enums/users.enum'
import { UpdateAmountRule } from './rules/update-amount'
import { InternalServerErrorException, Validator, type ContextHandler } from 'lykosjs'
import { verifyUser } from '../../config/token/verify-user'
import { sequelize } from '../../config/db/sequelize'

export class PlatformWalletsController {
  private readonly sequelize = sequelize
  constructor(
    private readonly platformWalletSchema: typeof PlatformWalletSchema,
    private readonly userSchema: typeof UserSchema,
  ) {}

  readonly findBalance: ContextHandler = async (ctx, reply) => {
    const wallet = await this.platformWalletSchema.findOne()

    if (!wallet) {
      return reply.NotFound({
        success: false,
        message: 'Platform wallet not found',
      })
    }

    return reply.OK({
      success: true,
      data: {
        balance: Number(wallet.balance),
      },
    })
  }

  readonly withdraw: ContextHandler = async (ctx, reply) => {
    const adminId = ctx.user!.id

    const { amount } = await ctx.json<{ amount: number }>()

    const validation = Validator.validate({ amount }, UpdateAmountRule)

    if (!validation.valid) {
      return reply.UnprocessableContent({
        success: false,
        message: 'Validation failed',
        errors: validation.errors,
      })
    }

    const transaction = await this.sequelize.transaction()
    try {
      const wallet = await this.platformWalletSchema.findOne({
        transaction,
        lock: transaction.LOCK.UPDATE,
      })

      if (!wallet) {
        await transaction.rollback()
        return reply.NotFound({
          success: false,
          message: 'Platform wallet not found',
        })
      }
      // 2. Make sure the target user is an admin
      const admin = await this.userSchema.findOne({
        where: {
          id: adminId,
          role: UserRole.ADMIN,
        },
        transaction,
        lock: transaction.LOCK.UPDATE,
      })

      if (!admin) {
        await transaction.rollback()
        return reply.NotFound({
          success: false,
          message: 'Admin not found',
        })
      }

      const walletBalance = Number(wallet.balance)

      // 3. Check platform balance
      if (walletBalance < amount) {
        await transaction.rollback()
        return reply.BadRequest({
          success: false,
          message: 'Insufficient platform wallet balance to complete this operation.',
        })
      }
      // 4. Withdraw from platform
      wallet.balance = walletBalance - amount

      await wallet.save({
        transaction,
      })

      // 5. Add money to admin balance
      admin.balance = Number(admin.balance) + amount

      await admin.save({
        transaction,
      })

      // 6. Commit
      await transaction.commit()

      return reply.OK({
        success: true,
        message: 'Funds transferred successfully.',
        data: {
          amount,
          platformBalance: Number(wallet.balance),
          adminBalance: Number(admin.balance),
        },
      })
    } catch (error) {
      await transaction.rollback()
      throw new InternalServerErrorException('Failed to withdraw amount', {
        cause: error,
      })
    }
  }

  verifyToken(token: string) {
    return verifyUser(token)
  }
}
