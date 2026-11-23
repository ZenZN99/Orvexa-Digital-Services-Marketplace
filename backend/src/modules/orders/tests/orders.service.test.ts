import { afterEach, beforeEach, describe, expect, it, mock, spyOn, type Mock } from 'bun:test'
import { BadRequestException, InternalServerErrorException, NotFoundException } from 'lykosjs'
import { sequelize } from '../../../config/db/sequelize'
import { buildPagination } from '../../../utilities/pagination'
import type { CartItemSchema } from '../../carts/schemas/cart-item.schema'
import type { CartSchema } from '../../carts/schemas/cart.schema'
import { ServiceStatus } from '../../services/schemas/enums/service.enum'
import { OrdersService } from '../orders.service'
import { OrderStatus } from '../schemas/enums/order.enum'
import type { OrderSchema } from '../schemas/order.schema'

// ───────────────────────── types ─────────────────────────

interface FakeTransaction {
  commit: Mock<() => Promise<void>>
  rollback: Mock<() => Promise<void>>
  LOCK: { UPDATE: string }
}

interface FakeOrder {
  id: string
  status: OrderStatus
  destroy: Mock<() => Promise<void>>
}

interface FakeCartItem {
  serviceId: string
  service: {
    title: string
    description: string
    price: string | number
    deliveryDays: number
    images: string[]
    freelancerId: string
    freelancer: {
      user: {
        id: string
        firstName: string
        lastName: string
        profile: { avatar: string } | null
      }
    }
  }
}

interface FakeOrderSchema {
  create: Mock<(data: unknown, options: unknown) => Promise<{ id: string }>>
  findAndCountAll: Mock<(options: unknown) => Promise<{ rows: unknown[]; count: number }>>
  findAll: Mock<(options: unknown) => Promise<unknown[]>>
  findOne: Mock<(options: unknown) => Promise<FakeOrder | null>>
}

interface FakeCartSchema {
  findOne: Mock<(options: unknown) => Promise<{ id: string } | null>>
}

interface FakeCartItemSchema {
  findAll: Mock<(options: unknown) => Promise<FakeCartItem[]>>
  destroy: Mock<(options: unknown) => Promise<number>>
}

// ───────────────────────── helpers ─────────────────────────

const userId = 'user-1'
const cartId = 'cart-1'
const orderId = 'order-1'

const makeOrder = (overrides: Partial<FakeOrder> = {}): FakeOrder => ({
  id: orderId,
  status: OrderStatus.PENDING_PAYMENT,
  destroy: mock(async (): Promise<void> => {}),
  ...overrides,
})

const makeCartItem = (
  serviceId: string,
  price: string | number,
  overrides: Partial<FakeCartItem['service']> = {},
): FakeCartItem => ({
  serviceId,
  service: {
    title: `Service ${serviceId}`,
    description: `Description ${serviceId}`,
    price,
    deliveryDays: 3,
    images: ['image-1.png'],
    freelancerId: 'freelancer-1',
    freelancer: {
      user: {
        id: 'freelancer-user-1',
        firstName: 'Jane',
        lastName: 'Doe',
        profile: { avatar: 'avatar.png' },
      },
    },
    ...overrides,
  },
})

const plain = (value: unknown): unknown => value

// Resolves with the thrown value (or null) so we can inspect it.
const captureError = (promise: Promise<unknown>): Promise<unknown> =>
  promise.then(
    () => null,
    (error: unknown) => error,
  )

// ───────────────────────── tests ─────────────────────────

describe('OrdersService', () => {
  let transaction: FakeTransaction
  let transactionSpy: Mock<(...args: unknown[]) => Promise<FakeTransaction>>
  let orderSchema: FakeOrderSchema
  let cartSchema: FakeCartSchema
  let cartItemSchema: FakeCartItemSchema
  let service: OrdersService

  beforeEach(() => {
    transaction = {
      commit: mock(async (): Promise<void> => {}),
      rollback: mock(async (): Promise<void> => {}),
      LOCK: { UPDATE: 'UPDATE' },
    }

    // `sequelize` is a module singleton used directly by the service.
    transactionSpy = spyOn(sequelize, 'transaction') as unknown as Mock<
      (...args: unknown[]) => Promise<FakeTransaction>
    >

    transactionSpy.mockResolvedValue(transaction)
    transactionSpy.mockResolvedValue(transaction)

    orderSchema = {
      create: mock(
        async (_data: unknown, _options: unknown): Promise<{ id: string }> => ({ id: orderId }),
      ),
      findAndCountAll: mock(async (_options: unknown) => ({
        rows: [] as unknown[],
        count: 0,
      })),
      findAll: mock(async (_options: unknown): Promise<unknown[]> => []),
      findOne: mock(async (_options: unknown): Promise<FakeOrder | null> => null),
    }
    cartSchema = {
      findOne: mock(async (_options: unknown): Promise<{ id: string } | null> => ({ id: cartId })),
    }
    cartItemSchema = {
      findAll: mock(async (_options: unknown): Promise<FakeCartItem[]> => []),
      destroy: mock(async (_options: unknown): Promise<number> => 0),
    }

    service = new OrdersService(
      orderSchema as unknown as typeof OrderSchema,
      cartSchema as unknown as typeof CartSchema,
      cartItemSchema as unknown as typeof CartItemSchema,
    )
  })

  afterEach(() => {
    transactionSpy.mockRestore()
  })

  // ───────────────────────── create ─────────────────────────
  describe('create', () => {
    // The early exits roll back and throw inside the `try`, so the `catch`
    // rolls back a second time and wraps the error.
    it('wraps a missing cart in InternalServerErrorException and rolls back', async () => {
      cartSchema.findOne.mockResolvedValue(null)

      const error = await captureError(service.create(userId))

      expect(error).toBeInstanceOf(InternalServerErrorException)
      expect((error as Error).cause).toBeInstanceOf(NotFoundException)
      expect(transaction.rollback).toHaveBeenCalled()
      expect(transaction.commit).not.toHaveBeenCalled()
      expect(cartItemSchema.findAll).not.toHaveBeenCalled()
      expect(orderSchema.create).not.toHaveBeenCalled()
    })

    it('wraps an empty cart in InternalServerErrorException and rolls back', async () => {
      cartItemSchema.findAll.mockResolvedValue([])

      const error = await captureError(service.create(userId))

      expect(error).toBeInstanceOf(InternalServerErrorException)
      expect((error as Error).cause).toBeInstanceOf(BadRequestException)
      expect(transaction.rollback).toHaveBeenCalled()
      expect(transaction.commit).not.toHaveBeenCalled()
      expect(orderSchema.create).not.toHaveBeenCalled()
      expect(cartItemSchema.destroy).not.toHaveBeenCalled()
    })

    it("locks the user's cart inside the transaction", async () => {
      cartItemSchema.findAll.mockResolvedValue([makeCartItem('service-1', 10)])

      await service.create(userId)

      expect(cartSchema.findOne).toHaveBeenCalledWith({
        where: { userId },
        transaction,
        lock: 'UPDATE',
      })
    })

    it('only loads the cart items whose service is published', async () => {
      cartItemSchema.findAll.mockResolvedValue([makeCartItem('service-1', 10)])

      await service.create(userId)

      expect(cartItemSchema.findAll).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { cartId },
          transaction,
          include: expect.arrayContaining([
            expect.objectContaining({
              as: 'service',
              where: { status: ServiceStatus.PUBLISHED },
            }),
          ]),
        }),
      )
    })

    it('snapshots the services, sums the total and creates a pending-payment order', async () => {
      cartItemSchema.findAll.mockResolvedValue([
        makeCartItem('service-1', '10.50'),
        makeCartItem('service-2', 20),
      ])

      await service.create(userId)

      expect(orderSchema.create).toHaveBeenCalledWith(
        {
          clientId: userId,
          services: [
            {
              id: 'service-1',
              title: 'Service service-1',
              description: 'Description service-1',
              price: 10.5,
              deliveryDays: 3,
              images: ['image-1.png'],
              freelancer: {
                id: 'freelancer-1',
                user: {
                  id: 'freelancer-user-1',
                  firstName: 'Jane',
                  lastName: 'Doe',
                  profile: { avatar: 'avatar.png' },
                },
              },
            },
            expect.objectContaining({ id: 'service-2', price: 20 }),
          ],
          totalAmount: 30.5,
          status: OrderStatus.PENDING_PAYMENT,
        },
        { transaction },
      )
    })

    it('defaults the freelancer avatar to null when they have no profile', async () => {
      cartItemSchema.findAll.mockResolvedValue([
        makeCartItem('service-1', 10, {
          freelancer: {
            user: {
              id: 'freelancer-user-1',
              firstName: 'Jane',
              lastName: 'Doe',
              profile: null,
            },
          },
        }),
      ])

      await service.create(userId)

      expect(orderSchema.create).toHaveBeenCalledWith(
        expect.objectContaining({
          services: [
            expect.objectContaining({
              freelancer: expect.objectContaining({
                user: expect.objectContaining({ profile: { avatar: null } }),
              }),
            }),
          ],
        }),
        expect.anything(),
      )
    })

    it('empties the cart, commits and returns the created order', async () => {
      cartItemSchema.findAll.mockResolvedValue([makeCartItem('service-1', 10)])
      const order = { id: 'created-1' }
      orderSchema.create.mockResolvedValue(order)

      const result = await service.create(userId)

      expect(cartItemSchema.destroy).toHaveBeenCalledWith({
        where: { cartId },
        transaction,
      })
      expect(transaction.commit).toHaveBeenCalledTimes(1)
      expect(transaction.rollback).not.toHaveBeenCalled()
      expect(plain(result)).toEqual({
        success: true,
        message: 'Order created successfully',
        data: order,
      })
    })

    it('rolls back and wraps the error when something fails', async () => {
      cartItemSchema.findAll.mockResolvedValue([makeCartItem('service-1', 10)])
      orderSchema.create.mockRejectedValue(new Error('boom'))

      const error = await captureError(service.create(userId))

      expect(error).toBeInstanceOf(InternalServerErrorException)
      expect((error as Error).cause).toBeInstanceOf(Error)
      expect(transaction.rollback).toHaveBeenCalledTimes(1)
      expect(transaction.commit).not.toHaveBeenCalled()
      expect(cartItemSchema.destroy).not.toHaveBeenCalled()
    })

    it.todo(
      'rethrows NotFoundException / BadRequestException as is and rolls back only once (today they are wrapped in InternalServerErrorException and rollback runs twice)',
    )
  })

  // ───────────────────────── findAll ─────────────────────────
  describe('findAll', () => {
    it('uses the default page and limit when none are given', async () => {
      await service.findAll()

      expect(orderSchema.findAndCountAll).toHaveBeenCalledWith(
        expect.objectContaining({
          limit: 10,
          offset: 0,
          order: [['createdAt', 'DESC']],
          distinct: true,
        }),
      )
    })

    it('derives the offset from the page and limit', async () => {
      await service.findAll(3, 5)

      expect(orderSchema.findAndCountAll).toHaveBeenCalledWith(
        expect.objectContaining({ limit: 5, offset: 10 }),
      )
    })

    it('includes the client with only its public fields', async () => {
      await service.findAll()

      expect(orderSchema.findAndCountAll).toHaveBeenCalledWith(
        expect.objectContaining({
          include: [
            expect.objectContaining({
              as: 'client',
              attributes: ['id', 'firstName', 'lastName', 'email'],
            }),
          ],
        }),
      )
    })

    it('returns the orders with their pagination', async () => {
      const rows = [{ id: 'o1' }, { id: 'o2' }]
      orderSchema.findAndCountAll.mockResolvedValue({ rows, count: 12 })

      const result = await service.findAll(2, 5)

      expect(plain(result)).toEqual({
        success: true,
        data: rows,
        pagination: buildPagination(12, 2, 5),
      })
    })
  })

  // ───────────────────────── findMe ─────────────────────────
  describe('findMe', () => {
    it("returns the client's orders, newest first", async () => {
      const orders = [{ id: 'o1' }, { id: 'o2' }]
      orderSchema.findAll.mockResolvedValue(orders)

      const result = await service.findMe(userId)

      expect(orderSchema.findAll).toHaveBeenCalledWith({
        where: { clientId: userId },
        order: [['createdAt', 'DESC']],
      })
      expect(plain(result)).toEqual({ success: true, data: orders })
    })
  })

  // ───────────────────────── findOne ─────────────────────────
  describe('findOne', () => {
    it("throws NotFoundException when the order isn't the client's", async () => {
      orderSchema.findOne.mockResolvedValue(null)

      const error = await captureError(service.findOne(userId, orderId))

      expect(error).toBeInstanceOf(NotFoundException)
      expect(orderSchema.findOne).toHaveBeenCalledWith({
        where: { id: orderId, clientId: userId },
      })
    })

    it('returns the order', async () => {
      const order = makeOrder()
      orderSchema.findOne.mockResolvedValue(order)

      const result = await service.findOne(userId, orderId)

      expect(plain(result)).toEqual({ success: true, data: order })
    })
  })

  // ───────────────────────── delete ─────────────────────────
  describe('delete', () => {
    it("throws NotFoundException when the order isn't the client's", async () => {
      orderSchema.findOne.mockResolvedValue(null)

      const error = await captureError(service.delete(userId, orderId))

      expect(error).toBeInstanceOf(NotFoundException)
      expect(orderSchema.findOne).toHaveBeenCalledWith({
        where: { id: orderId, clientId: userId },
      })
    })

    it("throws BadRequestException and keeps the order when it isn't awaiting payment", async () => {
      const paidStatus = Object.values(OrderStatus).find(
        (status) => status !== OrderStatus.PENDING_PAYMENT,
      ) as OrderStatus
      const order = makeOrder({ status: paidStatus })
      orderSchema.findOne.mockResolvedValue(order)

      const error = await captureError(service.delete(userId, orderId))

      expect(error).toBeInstanceOf(BadRequestException)
      expect(order.destroy).not.toHaveBeenCalled()
    })

    it('destroys an order that is awaiting payment', async () => {
      const order = makeOrder({ status: OrderStatus.PENDING_PAYMENT })
      orderSchema.findOne.mockResolvedValue(order)

      const result = await service.delete(userId, orderId)

      expect(order.destroy).toHaveBeenCalledTimes(1)
      expect(plain(result)).toEqual({
        success: true,
        message: 'Order deleted successfully',
      })
    })
  })
})
