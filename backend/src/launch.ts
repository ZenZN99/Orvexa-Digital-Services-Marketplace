import { corsMiddleware, loggerMiddleware, Lykos } from 'lykosjs'
import { FRONTEND_URL } from './url'
import { Modules } from './modules'
import { connectDB } from './config/db/connect-db'
import { PresenceGateway } from './config/gateways/presence.gateway'
import { AuthSocketAdapter } from './config/adapters/socket.adapter'
import { NotificationGateway } from './config/gateways/notification.gateway'
import { redisConfig } from './config/instances/redis-instance'
import { MessageGateway } from './config/gateways/message.gateway'

async function launch() {
  const app = new Lykos()

  await connectDB()

  await redisConfig.connect()

  app.use(
    corsMiddleware({
      origin: FRONTEND_URL,
      credentials: true,
    }),
  )
  app.use(loggerMiddleware)

  // must come BEFORE modules(): it registers the Socket.IO server in the container
  const io = app.socketIO({
    cors: {
      origin: FRONTEND_URL,
      credentials: true,
    },
  })

  NotificationGateway.setServer(io)
  MessageGateway.setServer(io)

  app.modules(Modules)

  const authSocketAdapter = new AuthSocketAdapter()

  authSocketAdapter.initialize(io)

  const presenceGateway = new PresenceGateway(io)

  io.on('connection', (socket) => {
    presenceGateway.handleConnection(socket)

    socket.on('disconnect', () => {
      presenceGateway.handleDisconnect(socket)
    })
  })

  app.GET('/', async (ctx, reply) => reply.send('Welcome to LykosJS 🐺'))

  app.listen(4000, () => console.log('🐺 LykosJS is running at http://localhost:4000'))
}

launch().catch((error: unknown) => {
  console.error('🐺 [LykosJS] Failed to start application:', error)
  process.exit(1)
})
