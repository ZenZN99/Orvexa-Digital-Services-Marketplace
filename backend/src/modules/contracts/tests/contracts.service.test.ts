import { afterEach, beforeEach, describe, expect, it, mock, spyOn, type Mock } from 'bun:test'
import { BadRequestException, InternalServerErrorException, NotFoundException } from 'lykosjs'
import { Op } from 'sequelize'
import { sequelize } from '../../../config/db/sequelize'
import { redisManager } from '../../../config/instances/redis-instance'
import { buildPagination } from '../../../utilities/pagination'
import type { FreelancerSchema } from '../../freelancers/schemas/freelancer.schema'
import type { NotificationsService } from '../../notifications/notifications.service'
import { NotificationType } from '../../notifications/schemas/enums/notification.enum'
import { OrderStatus } from '../../orders/schemas/enums/order.enum'
import type { OrderSchema } from '../../orders/schemas/order.schema'
import { PaymentStatus } from '../../payments/schemas/enums/payment.enum'
import type { PaymentSchema } from '../../payments/schemas/payment.schema'
import type { PlatformWalletSchema } from '../../platform-wallets/schemas/platform-wallet.schema'
import type { ServiceSchema } from '../../services/schemas/service.schema'
import { UserRole } from '../../users/schemas/enums/users.enum'
import type { UserSchema } from '../../users/schemas/user.schema'
import { ContractsService } from '../contracts.service'
import type { ContractSchema } from '../schemas/contract.schema'
import { ContractStatus } from '../schemas/enums/contract.enum'

// ───────────────────────── types ─────────────────────────

type SaveMock = Mock<(options?: unknown) => Promise<void>>

interface FakeContract {
  id: string
  clientId: string
  freelancerId: string
  orderId: string
  serviceId: string
  amount: number | string
  status: ContractStatus
  deadline: Date
  completedAt: Date | null
  deliveredAt: Date | null
  save: SaveMock
}

interface FakeUser {
  id: string
  balance: number | string
  frozenBalance: number | string
  save: SaveMock
}

interface FakeFreelancer {
  id: string
  userId: string
  completedOrders: number
  save: SaveMock
}

interface FakeOrder {
  id: string
  status: unknown
  save: SaveMock
}

interface FakeServiceRecord {
  id: string
  ordersCount: number
  save: SaveMock
}

interface FakePayment {
  id: string
  status: unknown
  save: SaveMock
}

interface FakeWallet {
  key: string
  balance: number | string
  save: SaveMock
}

interface FakeTransaction {
  commit: Mock<() => Promise<void>>
  rollback: Mock<() => Promise<void>>
  LOCK: { UPDATE: string }
}

interface FakeContractSchema {
  findAll: Mock<(options: unknown) => Promise<unknown[]>>
  findAndCountAll: Mock<(options: unknown) => Promise<{ rows: unknown[]; count: number }>>
  findOne: Mock<(options: unknown) => Promise<FakeContract | null>>
  findByPk: Mock<(id: string, options?: unknown) => Promise<FakeContract | null>>
}

interface FakeUserSchema {
  findOne: Mock<(options: unknown) => Promise<FakeUser | null>>
  findByPk: Mock<(id: string, options?: unknown) => Promise<FakeUser | null>>
}

interface FakeFreelancerSchema {
  findByPk: Mock<(id: string, options?: unknown) => Promise<FakeFreelancer | null>>
}

interface FakeOrderSchema {
  findByPk: Mock<(id: string, options?: unknown) => Promise<FakeOrder | null>>
}

interface FakeServiceSchema {
  findByPk: Mock<(id: string, options?: unknown) => Promise<FakeServiceRecord | null>>
}

interface FakePlatformWalletSchema {
  findOne: Mock<(options: unknown) => Promise<FakeWallet | null>>
  create: Mock<(data: unknown, options?: unknown) => Promise<FakeWallet>>
}

interface FakePaymentSchema {
  findOne: Mock<(options: unknown) => Promise<FakePayment | null>>
}

interface FakeNotificationsService {
  create: Mock<(data: unknown) => Promise<void>>
}

// ───────────────────────── helpers ─────────────────────────

const userId = 'user-1'
const contractId = 'contract-1'
const clientId = 'client-1'
const freelancerId = 'freelancer-1'
const freelancerUserId = 'freelancer-user-1'
const orderId = 'order-1'
const serviceId = 'service-1'

const minutesFromNow = (minutes: number): Date => new Date(Date.now() + minutes * 60_000)

const makeSave = (): SaveMock => mock(async (_options?: unknown): Promise<void> => {})

const makeContract = (overrides: Partial<FakeContract> = {}): FakeContract => ({
  id: contractId,
  clientId,
  freelancerId,
  orderId,
  serviceId,
  amount: 100,
  status: ContractStatus.IN_PROGRESS,
  deadline: minutesFromNow(-1),
  completedAt: null,
  deliveredAt: null,
  save: makeSave(),
  ...overrides,
})

const makeUser = (overrides: Partial<FakeUser> = {}): FakeUser => ({
  id: clientId,
  balance: 0,
  frozenBalance: 0,
  save: makeSave(),
  ...overrides,
})

const makeFreelancer = (overrides: Partial<FakeFreelancer> = {}): FakeFreelancer => ({
  id: freelancerId,
  userId: freelancerUserId,
  completedOrders: 3,
  save: makeSave(),
  ...overrides,
})

const makeOrder = (overrides: Partial<FakeOrder> = {}): FakeOrder => ({
  id: orderId,
  status: 'initial',
  save: makeSave(),
  ...overrides,
})

const makeServiceRecord = (overrides: Partial<FakeServiceRecord> = {}): FakeServiceRecord => ({
  id: serviceId,
  ordersCount: 7,
  save: makeSave(),
  ...overrides,
})

const makePayment = (overrides: Partial<FakePayment> = {}): FakePayment => ({
  id: 'payment-1',
  status: 'initial',
  save: makeSave(),
  ...overrides,
})

const makeWallet = (overrides: Partial<FakeWallet> = {}): FakeWallet => ({
  key: 'platform',
  balance: 0,
  save: makeSave(),
  ...overrides,
})

const plain = (value: unknown): unknown => value

// Resolves with the thrown value (or null) so we can inspect it.
const captureError = (promise: Promise<unknown>): Promise<unknown> =>
  promise.then(
    () => null,
    (error: unknown) => error,
  )

// ───────────────────────── tests ─────────────────────────

describe('ContractsService', () => {
  let contractSchema: FakeContractSchema
  let userSchema: FakeUserSchema
  let freelancerSchema: FakeFreelancerSchema
  let orderSchema: FakeOrderSchema
  let serviceSchema: FakeServiceSchema
  let platformWalletSchema: FakePlatformWalletSchema
  let paymentSchema: FakePaymentSchema
  let notificationsService: FakeNotificationsService
  let transaction: FakeTransaction
  let service: ContractsService

  let transactionSpy: Mock<(...args: unknown[]) => Promise<FakeTransaction>>
  let redisDelSpy: Mock<(...args: unknown[]) => Promise<number>>
  let logSpy: Mock<typeof console.log>
  let errorSpy: Mock<typeof console.error>

  beforeEach(() => {
    transaction = {
      commit: mock(async (): Promise<void> => {}),
      rollback: mock(async (): Promise<void> => {}),
      LOCK: { UPDATE: 'UPDATE' },
    }

    // `sequelize` and `redisManager` are module singletons used directly by the service.
    transactionSpy = spyOn(sequelize, 'transaction') as unknown as Mock<
      (...args: unknown[]) => Promise<FakeTransaction>
    >
    transactionSpy.mockResolvedValue(transaction)

    redisDelSpy = spyOn(redisManager, 'del') as unknown as Mock<
      (...args: unknown[]) => Promise<number>
    >
    redisDelSpy.mockResolvedValue(1)

    contractSchema = {
      findAll: mock(async (_options: unknown): Promise<unknown[]> => []),
      findAndCountAll: mock(async (_options: unknown) => ({ rows: [] as unknown[], count: 0 })),
      findOne: mock(async (_options: unknown): Promise<FakeContract | null> => null),
      findByPk: mock(async (_id: string, _options?: unknown): Promise<FakeContract | null> => null),
    }
    userSchema = {
      findOne: mock(async (_options: unknown): Promise<FakeUser | null> => null),
      findByPk: mock(async (_id: string, _options?: unknown): Promise<FakeUser | null> => null),
    }
    freelancerSchema = {
      findByPk: mock(
        async (_id: string, _options?: unknown): Promise<FakeFreelancer | null> => null,
      ),
    }
    orderSchema = {
      findByPk: mock(async (_id: string, _options?: unknown): Promise<FakeOrder | null> => null),
    }
    serviceSchema = {
      findByPk: mock(
        async (_id: string, _options?: unknown): Promise<FakeServiceRecord | null> => null,
      ),
    }
    platformWalletSchema = {
      findOne: mock(async (_options: unknown): Promise<FakeWallet | null> => null),
      create: mock(async (_data: unknown, _options?: unknown): Promise<FakeWallet> => makeWallet()),
    }
    paymentSchema = {
      findOne: mock(async (_options: unknown): Promise<FakePayment | null> => null),
    }
    notificationsService = {
      create: mock(async (_data: unknown): Promise<void> => {}),
    }

    logSpy = spyOn(console, 'log').mockImplementation(() => {})
    errorSpy = spyOn(console, 'error').mockImplementation(() => {})

    service = new ContractsService(
      contractSchema as unknown as typeof ContractSchema,
      userSchema as unknown as typeof UserSchema,
      freelancerSchema as unknown as typeof FreelancerSchema,
      orderSchema as unknown as typeof OrderSchema,
      serviceSchema as unknown as typeof ServiceSchema,
      platformWalletSchema as unknown as typeof PlatformWalletSchema,
      paymentSchema as unknown as typeof PaymentSchema,
      notificationsService as unknown as NotificationsService,
    )
  })

  afterEach(() => {
    transactionSpy.mockRestore()
    redisDelSpy.mockRestore()
    logSpy.mockRestore()
    errorSpy.mockRestore()
  })

  // Used by expireContract / complete: any failure rolls back and is wrapped
  // in an InternalServerErrorException whose `cause` is the original error.
  const expectWrapped = async (promise: Promise<unknown>, cause: unknown) => {
    const error = await captureError(promise)

    expect(error).toBeInstanceOf(InternalServerErrorException)
    expect((error as Error).cause).toBeInstanceOf(cause as never)
    expect(transaction.rollback).toHaveBeenCalledTimes(1)
    expect(transaction.commit).not.toHaveBeenCalled()
  }

  // ───────────────────────── findMe ─────────────────────────
  describe('findMe', () => {
    it('returns the contracts where the user is the client or the freelancer', async () => {
      const contracts = [{ id: 'c1' }, { id: 'c2' }]
      contractSchema.findAll.mockResolvedValue(contracts)

      const result = await service.findMe(userId)

      expect(contractSchema.findAll).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            [Op.or]: [{ clientId: userId }, { '$freelancer.userId$': userId }],
          },
          order: [['createdAt', 'DESC']],
        }),
      )
      expect(plain(result)).toEqual({ success: true, data: contracts })
    })
  })

  // ───────────────────────── findAll ─────────────────────────
  describe('findAll', () => {
    it('paginates the contracts and returns the pagination info', async () => {
      const rows = [{ id: 'c1' }]
      contractSchema.findAndCountAll.mockResolvedValue({ rows, count: 25 })

      const result = await service.findAll(2, 5, 5)

      expect(contractSchema.findAndCountAll).toHaveBeenCalledWith(
        expect.objectContaining({
          limit: 5,
          offset: 5,
          distinct: true,
          order: [['createdAt', 'DESC']],
        }),
      )
      expect(plain(result)).toEqual({
        success: true,
        data: rows,
        pagination: buildPagination(25, 2, 5),
      })
    })

    it('defaults to page 1 with a limit of 10', async () => {
      await service.findAll()

      expect(contractSchema.findAndCountAll).toHaveBeenCalledWith(
        expect.objectContaining({ limit: 10, offset: 0 }),
      )
    })
  })

  // ───────────────────────── findOne ─────────────────────────
  describe('findOne', () => {
    it('returns the contract when the user is a party of it', async () => {
      const contract = makeContract()
      contractSchema.findOne.mockResolvedValue(contract)

      const result = await service.findOne(userId, contractId)

      expect(contractSchema.findOne).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            id: contractId,
            [Op.or]: [{ clientId: userId }, { '$freelancer.userId$': userId }],
          },
        }),
      )
      expect(plain(result)).toEqual({ success: true, data: contract })
    })

    it('throws NotFoundException when the contract is not found', async () => {
      contractSchema.findOne.mockResolvedValue(null)

      const error = await captureError(service.findOne(userId, contractId))

      expect(error).toBeInstanceOf(NotFoundException)
    })
  })

  // ───────────────────────── expireContract ─────────────────────────
  describe('expireContract', () => {
    const arrange = (overrides: Partial<FakeContract> = {}) => {
      const contract = makeContract(overrides)
      const freelancer = makeFreelancer()
      const client = makeUser({ id: clientId, balance: 50, frozenBalance: 100 })
      const order = makeOrder()
      const payment = makePayment()
      const admin = makeUser({ id: 'admin-1' })

      contractSchema.findByPk.mockResolvedValue(contract)
      freelancerSchema.findByPk.mockResolvedValue(freelancer)
      userSchema.findByPk.mockResolvedValue(client)
      orderSchema.findByPk.mockResolvedValue(order)
      paymentSchema.findOne.mockResolvedValue(payment)
      userSchema.findOne.mockResolvedValue(admin)

      return { contract, freelancer, client, order, payment, admin }
    }

    it('locks the contract row inside the transaction', async () => {
      arrange()

      await service.expireContract(contractId)

      expect(contractSchema.findByPk).toHaveBeenCalledWith(contractId, {
        transaction,
        lock: transaction.LOCK.UPDATE,
      })
    })

    it('loads the order by primary key with a row lock', async () => {
      const { contract } = arrange()

      await service.expireContract(contractId)

      expect(orderSchema.findByPk).toHaveBeenCalledWith(contract.orderId, {
        transaction,
        lock: transaction.LOCK.UPDATE,
      })
    })

    it('looks up the payment by order and client with a row lock', async () => {
      const { order, client } = arrange()

      await service.expireContract(contractId)

      expect(paymentSchema.findOne).toHaveBeenCalledWith({
        where: { orderId: order.id, userId: client.id },
        transaction,
        lock: transaction.LOCK.UPDATE,
      })
    })

    it('rolls back when the contract does not exist', async () => {
      contractSchema.findByPk.mockResolvedValue(null)

      await expectWrapped(service.expireContract(contractId), NotFoundException)
    })

    it('does nothing when the contract is no longer in progress', async () => {
      const { contract, client } = arrange({ status: ContractStatus.DELIVERED })

      const result = await service.expireContract(contractId)

      expect(plain(result)).toBe(contract)
      expect(contract.status).toBe(ContractStatus.DELIVERED)
      expect(client.save).not.toHaveBeenCalled()
      expect(freelancerSchema.findByPk).not.toHaveBeenCalled()
      expect(transaction.commit).toHaveBeenCalledTimes(1)
      expect(transaction.rollback).not.toHaveBeenCalled()
    })

    it('does nothing when the deadline has not passed yet', async () => {
      const { contract, client } = arrange({ deadline: minutesFromNow(30) })

      const result = await service.expireContract(contractId)

      expect(plain(result)).toBe(contract)
      expect(contract.status).toBe(ContractStatus.IN_PROGRESS)
      expect(client.save).not.toHaveBeenCalled()
      expect(transaction.commit).toHaveBeenCalledTimes(1)
      expect(transaction.rollback).not.toHaveBeenCalled()
    })

    it('rolls back when the freelancer is missing', async () => {
      arrange()
      freelancerSchema.findByPk.mockResolvedValue(null)

      await expectWrapped(service.expireContract(contractId), NotFoundException)
    })

    it('rolls back when the client is missing', async () => {
      arrange()
      userSchema.findByPk.mockResolvedValue(null)

      await expectWrapped(service.expireContract(contractId), NotFoundException)
    })

    it('rolls back when the order is missing', async () => {
      arrange()
      orderSchema.findByPk.mockResolvedValue(null)

      await expectWrapped(service.expireContract(contractId), NotFoundException)
    })

    it('rolls back when the payment is missing', async () => {
      arrange()
      paymentSchema.findOne.mockResolvedValue(null)

      await expectWrapped(service.expireContract(contractId), NotFoundException)
    })

    it('rolls back when the contract amount is invalid', async () => {
      arrange({ amount: 0 })

      await expectWrapped(service.expireContract(contractId), BadRequestException)
    })

    it('rolls back when the amount is not a number', async () => {
      arrange({ amount: 'not-a-number' })

      await expectWrapped(service.expireContract(contractId), BadRequestException)
    })

    it("rolls back when the frozen balance can't cover the refund", async () => {
      const { client } = arrange({ amount: 100 })
      client.frozenBalance = 50

      await expectWrapped(service.expireContract(contractId), BadRequestException)
      expect(client.save).not.toHaveBeenCalled()
    })

    it('refunds the client, expires the contract and commits', async () => {
      const { contract, client, order, payment } = arrange({ amount: 100 })

      const result = await service.expireContract(contractId)

      expect(client.balance).toBe(150)
      expect(client.frozenBalance).toBe(0)
      expect(contract.status).toBe(ContractStatus.EXPIRED)
      expect(payment.status).toBe(PaymentStatus.REFUNDED)
      expect(order.status).toBe(OrderStatus.REFUNDED)

      expect(client.save).toHaveBeenCalledWith({ transaction })
      expect(contract.save).toHaveBeenCalledWith({ transaction })
      expect(payment.save).toHaveBeenCalledWith({ transaction })
      expect(order.save).toHaveBeenCalledWith({ transaction })

      expect(transaction.commit).toHaveBeenCalledTimes(1)
      expect(transaction.rollback).not.toHaveBeenCalled()
      expect(plain(result)).toBe(contract)
    })

    it('clears the cached contracts of both parties after the commit', async () => {
      arrange()

      await service.expireContract(contractId)

      expect(redisDelSpy).toHaveBeenCalledTimes(4)
      expect(redisDelSpy).toHaveBeenCalledWith(`contracts:me:${clientId}`)
      expect(redisDelSpy).toHaveBeenCalledWith(`contracts:me:${freelancerUserId}`)
      expect(redisDelSpy).toHaveBeenCalledWith(`contracts:one:${clientId}:${contractId}`)
      expect(redisDelSpy).toHaveBeenCalledWith(`contracts:one:${freelancerUserId}:${contractId}`)
    })

    it('notifies both the client and the freelancer from the admin', async () => {
      const { admin } = arrange()

      await service.expireContract(contractId)

      expect(userSchema.findOne).toHaveBeenCalledWith({
        where: { role: UserRole.ADMIN },
      })
      expect(notificationsService.create).toHaveBeenCalledTimes(2)
      expect(notificationsService.create).toHaveBeenNthCalledWith(
        1,
        expect.objectContaining({
          senderId: admin.id,
          receiverId: clientId,
          targetId: contractId,
          type: NotificationType.CONTRACT_EXPIRED,
          link: `/contract/${contractId}`,
        }),
      )
      expect(notificationsService.create).toHaveBeenNthCalledWith(
        2,
        expect.objectContaining({
          senderId: admin.id,
          receiverId: freelancerUserId,
          targetId: contractId,
          type: NotificationType.CONTRACT_EXPIRED,
          link: `/contract/${contractId}`,
        }),
      )
    })

    it('skips notifications when there is no admin user', async () => {
      const { contract } = arrange()
      userSchema.findOne.mockResolvedValue(null)

      const result = await service.expireContract(contractId)

      expect(notificationsService.create).not.toHaveBeenCalled()
      expect(plain(result)).toBe(contract)
    })

    it('does not fail or roll back when post-commit work throws', async () => {
      const { contract } = arrange()
      redisDelSpy.mockRejectedValue(new Error('redis down'))

      const result = await service.expireContract(contractId)

      expect(plain(result)).toBe(contract)
      expect(contract.status).toBe(ContractStatus.EXPIRED)
      expect(transaction.commit).toHaveBeenCalledTimes(1)
      expect(transaction.rollback).not.toHaveBeenCalled()
      expect(errorSpy).toHaveBeenCalled()
    })

    it('rolls back and wraps the error when saving fails before the commit', async () => {
      const { client } = arrange()
      client.save.mockRejectedValue(new Error('db down'))

      await expectWrapped(service.expireContract(contractId), Error)
    })
  })

  // ───────────────────────── complete ─────────────────────────
  describe('complete', () => {
    const arrange = (overrides: Partial<FakeContract> = {}) => {
      const contract = makeContract({
        status: ContractStatus.DELIVERED,
        ...overrides,
      })
      const order = makeOrder()
      const serviceRecord = makeServiceRecord({ ordersCount: 7 })
      const client = makeUser({ id: clientId, balance: 0, frozenBalance: 100 })
      const freelancer = makeFreelancer({ completedOrders: 3 })
      const freelancerUser = makeUser({
        id: freelancerUserId,
        balance: 10,
        frozenBalance: 0,
      })
      const wallet = makeWallet({ balance: 20 })
      const payment = makePayment()
      const admin = makeUser({ id: 'admin-1' })

      contractSchema.findOne.mockResolvedValue(contract)
      orderSchema.findByPk.mockResolvedValue(order)
      serviceSchema.findByPk.mockResolvedValue(serviceRecord)
      userSchema.findByPk.mockImplementation(async (id: string): Promise<FakeUser | null> => {
        if (id === client.id) return client
        if (id === freelancerUser.id) return freelancerUser
        return null
      })
      freelancerSchema.findByPk.mockResolvedValue(freelancer)
      platformWalletSchema.findOne.mockResolvedValue(wallet)
      paymentSchema.findOne.mockResolvedValue(payment)
      userSchema.findOne.mockResolvedValue(admin)

      return {
        contract,
        order,
        serviceRecord,
        client,
        freelancer,
        freelancerUser,
        wallet,
        payment,
        admin,
      }
    }

    const expectFailed = async (cause: unknown) => {
      await expectWrapped(service.complete(userId, contractId), cause)
      expect(notificationsService.create).not.toHaveBeenCalled()
    }

    it("rolls back when the contract doesn't belong to the client", async () => {
      contractSchema.findOne.mockResolvedValue(null)

      await expectFailed(NotFoundException)

      expect(contractSchema.findOne).toHaveBeenCalledWith({
        where: { id: contractId, clientId: userId },
        transaction,
        lock: transaction.LOCK.UPDATE,
      })
    })

    it("rolls back when the contract hasn't been delivered", async () => {
      arrange({ status: ContractStatus.IN_PROGRESS })

      await expectFailed(BadRequestException)
    })

    it('rolls back when the order is missing', async () => {
      arrange()
      orderSchema.findByPk.mockResolvedValue(null)

      await expectFailed(NotFoundException)
    })

    it('rolls back when the service is missing', async () => {
      arrange()
      serviceSchema.findByPk.mockResolvedValue(null)

      await expectFailed(NotFoundException)
    })

    it('rolls back when the client is missing', async () => {
      const { freelancerUser } = arrange()
      userSchema.findByPk.mockImplementation(
        async (id: string): Promise<FakeUser | null> =>
          id === freelancerUser.id ? freelancerUser : null,
      )

      await expectFailed(NotFoundException)
    })

    it('rolls back when the freelancer is missing', async () => {
      arrange()
      freelancerSchema.findByPk.mockResolvedValue(null)

      await expectFailed(NotFoundException)
    })

    it("rolls back when the freelancer's user is missing", async () => {
      const { client } = arrange()
      userSchema.findByPk.mockImplementation(
        async (id: string): Promise<FakeUser | null> => (id === client.id ? client : null),
      )

      await expectFailed(NotFoundException)
    })

    it('rolls back when the payment is missing', async () => {
      const { order, client } = arrange()
      paymentSchema.findOne.mockResolvedValue(null)

      await expectFailed(NotFoundException)

      expect(paymentSchema.findOne).toHaveBeenCalledWith({
        where: { userId: client.id, orderId: order.id },
        transaction,
        lock: transaction.LOCK.UPDATE,
      })
    })

    it('rolls back when the contract amount is invalid', async () => {
      arrange({ amount: 0 })

      await expectFailed(BadRequestException)
    })

    it("rolls back when the frozen balance can't cover the amount", async () => {
      const { client } = arrange({ amount: 100 })
      client.frozenBalance = 50

      await expectFailed(BadRequestException)
      expect(client.save).not.toHaveBeenCalled()
    })

    it("creates the platform wallet when it doesn't exist yet", async () => {
      arrange()
      const createdWallet = makeWallet({ balance: 0 })
      platformWalletSchema.findOne.mockResolvedValue(null)
      platformWalletSchema.create.mockResolvedValue(createdWallet)

      await service.complete(userId, contractId)

      expect(platformWalletSchema.create).toHaveBeenCalledWith(
        { key: 'platform', balance: 0 },
        { transaction },
      )
      expect(createdWallet.balance).toBe(5)
      expect(createdWallet.save).toHaveBeenCalledWith({ transaction })
    })

    it('splits the payment (5% commission), updates every record and commits', async () => {
      const {
        contract,
        order,
        serviceRecord,
        client,
        freelancer,
        freelancerUser,
        wallet,
        payment,
      } = arrange({ amount: 100 })

      const result = await service.complete(userId, contractId)

      expect(client.frozenBalance).toBe(0)
      expect(freelancerUser.balance).toBe(105)
      expect(wallet.balance).toBe(25)
      expect(freelancer.completedOrders).toBe(4)
      expect(serviceRecord.ordersCount).toBe(8)

      expect(contract.status).toBe(ContractStatus.COMPLETED)
      expect(contract.completedAt).toBeInstanceOf(Date)
      expect(order.status).toBe(OrderStatus.COMPLETED)
      expect(payment.status).toBe(PaymentStatus.COMPLETED)

      for (const record of [
        client,
        freelancerUser,
        freelancer,
        wallet,
        order,
        serviceRecord,
        contract,
        payment,
      ]) {
        expect(record.save).toHaveBeenCalledWith({ transaction })
      }

      expect(transaction.commit).toHaveBeenCalledTimes(1)
      expect(transaction.rollback).not.toHaveBeenCalled()
      expect(plain(result)).toEqual({
        success: true,
        message: 'Contract completed successfully',
        data: contract,
      })
    })

    it('notifies the freelancer and the client from the admin', async () => {
      const { admin, contract, freelancerUser, client } = arrange()

      await service.complete(userId, contractId)

      expect(notificationsService.create).toHaveBeenCalledTimes(2)
      expect(notificationsService.create).toHaveBeenNthCalledWith(
        1,
        expect.objectContaining({
          senderId: admin.id,
          receiverId: freelancerUser.id,
          targetId: contract.id,
          type: NotificationType.CONTRACT_COMPLETED,
        }),
      )
      expect(notificationsService.create).toHaveBeenNthCalledWith(
        2,
        expect.objectContaining({
          senderId: admin.id,
          receiverId: client.id,
          targetId: contract.id,
          type: NotificationType.CONTRACT_COMPLETED,
          link: `/contract/${contract.id}`,
        }),
      )
    })

    it('skips notifications when there is no admin user', async () => {
      arrange()
      userSchema.findOne.mockResolvedValue(null)

      const result = await service.complete(userId, contractId)

      expect(notificationsService.create).not.toHaveBeenCalled()
      expect(plain(result)).toMatchObject({ success: true })
    })

    it("doesn't fail or roll back when the post-commit notification throws", async () => {
      const { contract } = arrange()
      notificationsService.create.mockRejectedValue(new Error('notify down'))

      const result = await service.complete(userId, contractId)

      expect(plain(result)).toMatchObject({ success: true, data: contract })
      expect(transaction.commit).toHaveBeenCalledTimes(1)
      expect(transaction.rollback).not.toHaveBeenCalled()
      expect(errorSpy).toHaveBeenCalled()
    })

    it('rolls back and wraps the error when saving fails', async () => {
      const { client } = arrange()
      client.save.mockRejectedValue(new Error('db down'))

      await expectFailed(Error)
    })
  })

  // ───────────────────────── deliver ─────────────────────────
  // `deliver` has no transaction and no wrapping: it throws the exceptions directly.
  describe('deliver', () => {
    it("throws NotFoundException when the contract doesn't belong to the freelancer", async () => {
      contractSchema.findOne.mockResolvedValue(null)

      const error = await captureError(service.deliver(userId, contractId))

      expect(error).toBeInstanceOf(NotFoundException)
      expect(contractSchema.findOne).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: contractId },
          include: [expect.objectContaining({ as: 'freelancer', where: { userId } })],
        }),
      )
    })

    it("throws BadRequestException when the contract isn't in progress", async () => {
      contractSchema.findOne.mockResolvedValue(makeContract({ status: ContractStatus.DELIVERED }))

      const error = await captureError(service.deliver(userId, contractId))

      expect(error).toBeInstanceOf(BadRequestException)
    })

    it('throws BadRequestException when the deadline has already passed', async () => {
      const contract = makeContract({ deadline: minutesFromNow(-5) })
      contractSchema.findOne.mockResolvedValue(contract)

      const error = await captureError(service.deliver(userId, contractId))

      expect(error).toBeInstanceOf(BadRequestException)
      expect(contract.save).not.toHaveBeenCalled()
      expect(notificationsService.create).not.toHaveBeenCalled()
    })

    it('marks the contract as delivered and notifies the client', async () => {
      const contract = makeContract({ deadline: minutesFromNow(60) })
      contractSchema.findOne.mockResolvedValue(contract)

      const result = await service.deliver(userId, contractId)

      expect(contract.status).toBe(ContractStatus.DELIVERED)
      expect(contract.deliveredAt).toBeInstanceOf(Date)
      expect(contract.save).toHaveBeenCalledTimes(1)
      expect(notificationsService.create).toHaveBeenCalledWith(
        expect.objectContaining({
          senderId: userId,
          receiverId: clientId,
          targetId: contractId,
          type: NotificationType.CONTRACT_DELIVERED,
          link: `/contract/${contractId}`,
        }),
      )
      expect(plain(result)).toEqual({
        success: true,
        message: 'Contract delivered successfully.',
        data: contract,
      })
    })
  })
})
