import { RedisManager } from '../db/redis/redis'
import { RedisConfig } from '../db/redis/redis-config'

export const redisConfig = new RedisConfig()
export const redisManager = new RedisManager(redisConfig)
