import { beforeEach, describe, expect, it, mock, type Mock } from 'bun:test'
import type { ContextHandler } from 'lykosjs'
import { ServiceStatus } from '../../services/schemas/enums/service.enum'
import { ServiceSchema } from '../../services/schemas/service.schema'
import { CartsController } from '../carts.controller'
import type { CartItemSchema } from '../schemas/cart-item.schema'
import type { CartSchema } from '../schemas/cart.schema'

// ───────────────────────── types ─────────────────────────

type HandlerCtx = Parameters<ContextHandler>[0]
type HandlerReply = Parameters<ContextHandler>[1]

interface FakeCart {
  id: number
  userId: number
  items?: unknown[]
}

interface FakeCartItem {
  id: number
  cartId: number
  serviceId: string
  destroy: Mock<() => Promise<void>>
}

interface FakeCartSchema {
  findOne: Mock<(options: unknown) => Promise<FakeCart | null>>
  create: Mock<(data: unknown) => Promise<FakeCart>>
}

interface FakeCartItemSchema {
  findOne: Mock<(options: unknown) => Promise<FakeCartItem | null>>
  create: Mock<(data: unknown) => Promise<FakeCartItem>>
  destroy: Mock<(options: unknown) => Promise<number>>
}

interface FakeServiceSchema {
  findOne: Mock<(options: unknown) => Promise<object | null>>
}

interface Tagged {
  type: string
  payload: unknown
}

interface FakeReply {
  OK: Mock<(payload: unknown) => Tagged>
  Created: Mock<(payload: unknown) => Tagged>
  BadRequest: Mock<(payload: unknown) => Tagged>
  NotFound: Mock<(payload: unknown) => Tagged>
}

// ───────────────────────── helpers ─────────────────────────

const userId = 7
const serviceId = 'service-1'

// Include used by the first lookup in `findMe`.
const itemsInclude = [
  {
    association: 'items',
    include: [{ model: ServiceSchema, as: 'service' }],
  },
]

// Include used by the re-fetch after the cart is created in `findMe`.
// (The controller passes the model class directly here, not `{ model, as }`.)
const refetchInclude = [
  {
    association: 'items',
    include: [ServiceSchema],
  },
]

const makeCtx = (params: { serviceId?: string } = {}) => ({
  user: { id: userId },
  params,
})

const makeCart = (overrides: Partial<FakeCart> = {}): FakeCart => ({
  id: 100,
  userId,
  ...overrides,
})

const makeCartItem = (overrides: Partial<FakeCartItem> = {}): FakeCartItem => ({
  id: 500,
  cartId: 100,
  serviceId,
  destroy: mock(async (): Promise<void> => {}),
  ...overrides,
})

const tagged = (type: string) => mock((payload: unknown): Tagged => ({ type, payload }))

const asTagged = (result: unknown): Tagged => result as Tagged

const run = (handler: ContextHandler, ctx: ReturnType<typeof makeCtx>, reply: FakeReply) =>
  handler(ctx as unknown as HandlerCtx, reply as unknown as HandlerReply)

// ───────────────────────── tests ─────────────────────────

describe('CartsController', () => {
  let cartSchema: FakeCartSchema
  let cartItemSchema: FakeCartItemSchema
  let serviceSchema: FakeServiceSchema
  let reply: FakeReply
  let controller: CartsController

  beforeEach(() => {
    cartSchema = {
      findOne: mock(async (_options: unknown): Promise<FakeCart | null> => null),
      create: mock(async (_data: unknown): Promise<FakeCart> => makeCart()),
    }
    cartItemSchema = {
      findOne: mock(async (_options: unknown): Promise<FakeCartItem | null> => null),
      create: mock(async (_data: unknown): Promise<FakeCartItem> => makeCartItem()),
      destroy: mock(async (_options: unknown): Promise<number> => 0),
    }
    serviceSchema = {
      findOne: mock(async (_options: unknown): Promise<object | null> => null),
    }

    reply = {
      OK: tagged('ok'),
      Created: tagged('created'),
      BadRequest: tagged('bad-request'),
      NotFound: tagged('not-found'),
    }

    controller = new CartsController(
      cartSchema as unknown as typeof CartSchema,
      cartItemSchema as unknown as typeof CartItemSchema,
      serviceSchema as unknown as typeof ServiceSchema,
    )
  })

  // ───────────────────────── findMe ─────────────────────────
  describe('findMe', () => {
    it('returns the existing cart with its items and services', async () => {
      const cart = makeCart({ items: [] })
      cartSchema.findOne.mockResolvedValue(cart)

      const result = await run(controller.findMe, makeCtx(), reply)

      expect(cartSchema.findOne).toHaveBeenCalledTimes(1)
      expect(cartSchema.findOne).toHaveBeenCalledWith({
        where: { userId },
        include: itemsInclude,
      })
      expect(cartSchema.create).not.toHaveBeenCalled()
      expect(reply.OK).toHaveBeenCalledWith({ success: true, data: cart })
      expect(asTagged(result)).toEqual({
        type: 'ok',
        payload: { success: true, data: cart },
      })
    })

    it('creates a cart when none exists and returns it re-fetched with its relations', async () => {
      const created = makeCart()
      const loaded = makeCart({ items: [] })
      cartSchema.findOne.mockResolvedValueOnce(null).mockResolvedValueOnce(loaded)
      cartSchema.create.mockResolvedValue(created)

      await run(controller.findMe, makeCtx(), reply)

      expect(cartSchema.create).toHaveBeenCalledWith({ userId })
      expect(cartSchema.findOne).toHaveBeenCalledTimes(2)
      expect(cartSchema.findOne).toHaveBeenNthCalledWith(2, {
        where: { id: created.id },
        include: refetchInclude,
      })
      expect(reply.OK).toHaveBeenCalledWith({ success: true, data: loaded })
    })
  })

  // ───────────────────────── addItem ─────────────────────────
  describe('addItem', () => {
    it("returns 404 when the service doesn't exist or isn't published", async () => {
      serviceSchema.findOne.mockResolvedValue(null)

      const result = await run(controller.addItem, makeCtx({ serviceId }), reply)

      expect(serviceSchema.findOne).toHaveBeenCalledWith({
        where: { id: serviceId, status: ServiceStatus.PUBLISHED },
      })
      expect(reply.NotFound).toHaveBeenCalledWith({
        success: false,
        message: 'Service not found.',
      })
      expect(asTagged(result)).toEqual({
        type: 'not-found',
        payload: { success: false, message: 'Service not found.' },
      })
      expect(cartSchema.findOne).not.toHaveBeenCalled()
      expect(cartItemSchema.create).not.toHaveBeenCalled()
    })

    it('creates a cart first when the user has none, then adds the item', async () => {
      const cart = makeCart()
      const cartItem = makeCartItem({ cartId: cart.id })
      serviceSchema.findOne.mockResolvedValue({ id: serviceId })
      cartSchema.findOne.mockResolvedValue(null)
      cartSchema.create.mockResolvedValue(cart)
      cartItemSchema.findOne.mockResolvedValue(null)
      cartItemSchema.create.mockResolvedValue(cartItem)

      const result = await run(controller.addItem, makeCtx({ serviceId }), reply)

      expect(cartSchema.findOne).toHaveBeenCalledWith({ where: { userId } })
      expect(cartSchema.create).toHaveBeenCalledWith({ userId })
      expect(cartItemSchema.findOne).toHaveBeenCalledWith({
        where: { cartId: cart.id, serviceId },
      })
      expect(cartItemSchema.create).toHaveBeenCalledWith({
        cartId: cart.id,
        serviceId,
      })
      expect(reply.Created).toHaveBeenCalledWith({
        success: true,
        message: 'Service added to cart successfully.',
        data: cartItem,
      })
      expect(asTagged(result)).toEqual({
        type: 'created',
        payload: {
          success: true,
          message: 'Service added to cart successfully.',
          data: cartItem,
        },
      })
    })

    it('reuses the existing cart without creating a new one', async () => {
      const cart = makeCart()
      serviceSchema.findOne.mockResolvedValue({ id: serviceId })
      cartSchema.findOne.mockResolvedValue(cart)
      cartItemSchema.findOne.mockResolvedValue(null)
      cartItemSchema.create.mockResolvedValue(makeCartItem({ cartId: cart.id }))

      await run(controller.addItem, makeCtx({ serviceId }), reply)

      expect(cartSchema.create).not.toHaveBeenCalled()
      expect(cartItemSchema.create).toHaveBeenCalledWith({
        cartId: cart.id,
        serviceId,
      })
    })

    it('returns 400 when the service is already in the cart', async () => {
      const cart = makeCart()
      serviceSchema.findOne.mockResolvedValue({ id: serviceId })
      cartSchema.findOne.mockResolvedValue(cart)
      cartItemSchema.findOne.mockResolvedValue(makeCartItem({ cartId: cart.id }))

      const result = await run(controller.addItem, makeCtx({ serviceId }), reply)

      expect(reply.BadRequest).toHaveBeenCalledWith({
        success: false,
        message: 'This service is already in your cart.',
      })
      expect(asTagged(result)).toEqual({
        type: 'bad-request',
        payload: {
          success: false,
          message: 'This service is already in your cart.',
        },
      })
      expect(cartItemSchema.create).not.toHaveBeenCalled()
      expect(reply.Created).not.toHaveBeenCalled()
    })
  })

  // ───────────────────────── removeItem ─────────────────────────
  describe('removeItem', () => {
    it('returns 404 when the user has no cart', async () => {
      cartSchema.findOne.mockResolvedValue(null)

      const result = await run(controller.removeItem, makeCtx({ serviceId }), reply)

      expect(cartSchema.findOne).toHaveBeenCalledWith({ where: { userId } })
      expect(asTagged(result)).toEqual({
        type: 'not-found',
        payload: { success: false, message: 'Cart not found.' },
      })
      expect(cartItemSchema.findOne).not.toHaveBeenCalled()
    })

    it("returns 404 when the item isn't in the cart", async () => {
      const cart = makeCart()
      cartSchema.findOne.mockResolvedValue(cart)
      cartItemSchema.findOne.mockResolvedValue(null)

      const result = await run(controller.removeItem, makeCtx({ serviceId }), reply)

      expect(cartItemSchema.findOne).toHaveBeenCalledWith({
        where: { cartId: cart.id, serviceId },
      })
      expect(asTagged(result)).toEqual({
        type: 'not-found',
        payload: { success: false, message: 'Cart item not found.' },
      })
    })

    it('destroys the item and returns 200', async () => {
      const cart = makeCart()
      const cartItem = makeCartItem({ cartId: cart.id })
      cartSchema.findOne.mockResolvedValue(cart)
      cartItemSchema.findOne.mockResolvedValue(cartItem)

      const result = await run(controller.removeItem, makeCtx({ serviceId }), reply)

      expect(cartItem.destroy).toHaveBeenCalledTimes(1)
      expect(reply.OK).toHaveBeenCalledWith({
        success: true,
        message: 'Service removed from cart successfully.',
      })
      expect(asTagged(result)).toEqual({
        type: 'ok',
        payload: {
          success: true,
          message: 'Service removed from cart successfully.',
        },
      })
    })
  })

  // ───────────────────────── clearCart ─────────────────────────
  describe('clearCart', () => {
    it('returns 404 when the user has no cart', async () => {
      cartSchema.findOne.mockResolvedValue(null)

      const result = await run(controller.clearCart, makeCtx(), reply)

      expect(cartSchema.findOne).toHaveBeenCalledWith({ where: { userId } })
      expect(asTagged(result)).toEqual({
        type: 'not-found',
        payload: { success: false, message: 'Cart not found.' },
      })
      expect(cartItemSchema.destroy).not.toHaveBeenCalled()
    })

    it('destroys every item of the cart and returns 200', async () => {
      const cart = makeCart()
      cartSchema.findOne.mockResolvedValue(cart)
      cartItemSchema.destroy.mockResolvedValue(3)

      const result = await run(controller.clearCart, makeCtx(), reply)

      expect(cartItemSchema.destroy).toHaveBeenCalledWith({
        where: { cartId: cart.id },
      })
      expect(reply.OK).toHaveBeenCalledWith({
        success: true,
        message: 'Cart cleared successfully.',
      })
      expect(asTagged(result)).toEqual({
        type: 'ok',
        payload: { success: true, message: 'Cart cleared successfully.' },
      })
    })
  })
})
