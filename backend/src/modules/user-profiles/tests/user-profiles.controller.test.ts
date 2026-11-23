import { describe, it, expect, mock, beforeEach, spyOn } from 'bun:test'
import { UserRole } from '../../users/schemas/enums/users.enum'

// ---------------------------------------------------------------------------
// Mocks (must be registered BEFORE the controller is imported)
// ---------------------------------------------------------------------------
const uploadImage = mock()
const destroyImage = mock()
const validate = mock()
const verifyUser = mock()

mock.module('../../config/cloudinary/cloudinary', () => ({
  default: { images: { uploadImage, destroyImage } },
}))

mock.module('lykosjs', () => ({
  Validator: { validate },
}))

mock.module('./rules/update.rule', () => ({
  UpdateUserProfileRule: { bio: 'rule' },
}))

mock.module('../../config/token/verify-user', () => ({
  verifyUser,
}))

// Adjust this path if your controller file has a different name.
const { UserProfilesController } = await import('../user-profiles.controller')

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
type FakeProfile = {
  avatar?: { publicId: string; url?: string } | null
  cover?: { publicId: string; url?: string } | null
  bio?: string | null
  save: ReturnType<typeof mock>
}

function makeProfile(overrides: Partial<FakeProfile> = {}): FakeProfile {
  return {
    avatar: { publicId: 'old-avatar', url: 'https://cdn/old-avatar' },
    cover: { publicId: 'old-cover', url: 'https://cdn/old-cover' },
    bio: 'old bio',
    save: mock(async () => undefined),
    ...overrides,
  }
}

function makeFile(name = 'image.png', content = 'data') {
  return new File([content], name, { type: 'image/png' })
}

function makeFormData(fields: Record<string, string | File>) {
  const fd = new FormData()
  for (const [key, value] of Object.entries(fields)) {
    fd.append(key, value)
  }
  return fd
}

function makeCtx(formData: FormData, userId = 'user-1') {
  return {
    user: { id: userId },
    formData: async () => formData,
  } as any
}

function makeReply() {
  return {
    OK: mock((body: unknown) => ({ status: 200, body })),
    NotFound: mock((body: unknown) => ({ status: 404, body })),
    UnprocessableContent: mock((body: unknown) => ({ status: 422, body })),
  } as any
}

function makeController(profile: FakeProfile | null) {
  const findOne = mock(async () => profile)
  const schema = { findOne } as any
  const controller = new UserProfilesController(schema)
  return { controller, findOne }
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------
describe('UserProfilesController', () => {
  beforeEach(() => {
    uploadImage.mockReset()
    destroyImage.mockReset()
    validate.mockReset()
    verifyUser.mockReset()

    // Sensible defaults
    validate.mockImplementation(() => ({ valid: true, errors: [] }))
    destroyImage.mockImplementation(async () => undefined)
    uploadImage.mockImplementation(async (_file: File, folder: string) => ({
      publicId: `new-${folder}`,
      url: `https://cdn/new-${folder}`,
    }))
  })

  describe('update', () => {
    it('queries the profile by the authenticated user id', async () => {
      const profile = makeProfile()
      const { controller, findOne } = makeController(profile)

      await controller.update(makeCtx(makeFormData({}), 'user-42'), makeReply())

      expect(findOne).toHaveBeenCalledWith({ where: { userId: 'user-42' } })
    })

    it('returns 404 when the profile does not exist', async () => {
      const { controller } = makeController(null)
      const reply = makeReply()

      await controller.update(makeCtx(makeFormData({ bio: 'hello' })), reply)

      expect(reply.NotFound).toHaveBeenCalledWith({
        success: false,
        message: 'Profile not found',
      })
      expect(uploadImage).not.toHaveBeenCalled()
    })

    describe('bio handling', () => {
      it('saves a trimmed bio', async () => {
        const profile = makeProfile()
        const { controller } = makeController(profile)
        const reply = makeReply()

        await controller.update(makeCtx(makeFormData({ bio: '   new bio   ' })), reply)

        expect(validate).toHaveBeenCalledWith({ bio: 'new bio' }, { bio: 'rule' })
        expect(profile.bio).toBe('new bio')
        expect(profile.save).toHaveBeenCalledTimes(1)

        expect(reply.OK).toHaveBeenCalledWith({
          success: true,
          message: 'Profile updated successfully',
          data: profile,
        })
      })

      it('clears the bio when an empty string is sent', async () => {
        const profile = makeProfile({ bio: 'something' })
        const { controller } = makeController(profile)

        await controller.update(makeCtx(makeFormData({ bio: '    ' })), makeReply())

        expect(profile.bio).toBeNull()
        expect(validate).not.toHaveBeenCalled()
        expect(profile.save).toHaveBeenCalledTimes(1)
      })

      it('leaves the bio untouched when it is not sent', async () => {
        const profile = makeProfile({ bio: 'keep me' })
        const { controller } = makeController(profile)

        await controller.update(makeCtx(makeFormData({})), makeReply())

        expect(profile.bio).toBe('keep me')
        expect(validate).not.toHaveBeenCalled()
      })

      it('returns 422 on validation failure without uploading or saving', async () => {
        const errors = [{ field: 'bio', message: 'too long' }]
        validate.mockImplementation(() => ({ valid: false, errors }))

        const profile = makeProfile()
        const { controller } = makeController(profile)
        const reply = makeReply()

        await controller.update(
          makeCtx(
            makeFormData({
              bio: 'x'.repeat(1000),
              avatar: makeFile('a.png'),
              cover: makeFile('c.png'),
            }),
          ),
          reply,
        )

        expect(reply.UnprocessableContent).toHaveBeenCalledWith({
          success: false,
          message: 'Validation failed',
          errors,
        })
        expect(uploadImage).not.toHaveBeenCalled()
        expect(destroyImage).not.toHaveBeenCalled()
        expect(profile.save).not.toHaveBeenCalled()
      })
    })

    describe('image uploads', () => {
      it('uploads the avatar to the avatars folder and replaces the old one', async () => {
        const profile = makeProfile()
        const { controller } = makeController(profile)
        const file = makeFile('avatar.png')

        await controller.update(makeCtx(makeFormData({ avatar: file })), makeReply())

        expect(uploadImage).toHaveBeenCalledTimes(1)
        expect(uploadImage.mock.calls[0]![1]).toBe('user-profiles/avatars')
        expect(profile.avatar).toEqual({
          publicId: 'new-user-profiles/avatars',
          url: 'https://cdn/new-user-profiles/avatars',
        })
        // cover untouched
        expect(profile.cover?.publicId).toBe('old-cover')
        expect(destroyImage).toHaveBeenCalledTimes(1)
        expect(destroyImage).toHaveBeenCalledWith('old-avatar')
      })

      it('uploads the cover to the covers folder and replaces the old one', async () => {
        const profile = makeProfile()
        const { controller } = makeController(profile)

        await controller.update(
          makeCtx(makeFormData({ cover: makeFile('cover.png') })),
          makeReply(),
        )

        expect(uploadImage).toHaveBeenCalledTimes(1)
        expect(uploadImage.mock.calls[0]![1]).toBe('user-profiles/covers')
        expect(profile.cover?.publicId).toBe('new-user-profiles/covers')
        expect(profile.avatar?.publicId).toBe('old-avatar')
        expect(destroyImage).toHaveBeenCalledTimes(1)
        expect(destroyImage).toHaveBeenCalledWith('old-cover')
      })

      it('handles avatar, cover and bio together', async () => {
        const profile = makeProfile()
        const { controller } = makeController(profile)

        await controller.update(
          makeCtx(
            makeFormData({
              avatar: makeFile('a.png'),
              cover: makeFile('c.png'),
              bio: ' hi ',
            }),
          ),
          makeReply(),
        )

        expect(uploadImage).toHaveBeenCalledTimes(2)
        expect(profile.avatar?.publicId).toBe('new-user-profiles/avatars')
        expect(profile.cover?.publicId).toBe('new-user-profiles/covers')
        expect(profile.bio).toBe('hi')
        expect(destroyImage).toHaveBeenCalledWith('old-avatar')
        expect(destroyImage).toHaveBeenCalledWith('old-cover')
      })

      it('ignores empty files (size 0)', async () => {
        const profile = makeProfile()
        const { controller } = makeController(profile)

        await controller.update(
          makeCtx(
            makeFormData({
              avatar: new File([], 'empty.png', { type: 'image/png' }),
              cover: new File([], 'empty2.png', { type: 'image/png' }),
            }),
          ),
          makeReply(),
        )

        expect(uploadImage).not.toHaveBeenCalled()
        expect(destroyImage).not.toHaveBeenCalled()
        expect(profile.avatar?.publicId).toBe('old-avatar')
        expect(profile.cover?.publicId).toBe('old-cover')
      })

      it('ignores avatar/cover values that are not files', async () => {
        const profile = makeProfile()
        const { controller } = makeController(profile)

        await controller.update(
          makeCtx(makeFormData({ avatar: 'not-a-file', cover: 'nope' })),
          makeReply(),
        )

        expect(uploadImage).not.toHaveBeenCalled()
      })

      it('does not try to delete anything when there were no old images', async () => {
        const profile = makeProfile({ avatar: null, cover: undefined })
        const { controller } = makeController(profile)

        await controller.update(
          makeCtx(makeFormData({ avatar: makeFile('a.png'), cover: makeFile('c.png') })),
          makeReply(),
        )

        expect(uploadImage).toHaveBeenCalledTimes(2)
        expect(destroyImage).not.toHaveBeenCalled()
      })

      it('deletes old images only AFTER the profile has been saved', async () => {
        const order: string[] = []
        const profile = makeProfile()
        profile.save = mock(async () => {
          order.push('save')
        })
        destroyImage.mockImplementation(async (id: string) => {
          order.push(`destroy:${id}`)
        })

        const { controller } = makeController(profile)

        await controller.update(
          makeCtx(makeFormData({ avatar: makeFile('a.png'), cover: makeFile('c.png') })),
          makeReply(),
        )

        expect(order[0]).toBe('save')
        expect(order).toContain('destroy:old-avatar')
        expect(order).toContain('destroy:old-cover')
      })
    })

    describe('failure handling / cleanup', () => {
      it('cleans up the uploaded avatar when the cover upload fails', async () => {
        const profile = makeProfile()
        const { controller } = makeController(profile)

        uploadImage.mockImplementation(async (_file: File, folder: string) => {
          if (folder === 'user-profiles/covers') {
            throw new Error('cover upload failed')
          }
          return { publicId: 'fresh-avatar', url: 'https://cdn/fresh-avatar' }
        })

        await expect(
          controller.update(
            makeCtx(makeFormData({ avatar: makeFile('a.png'), cover: makeFile('c.png') })),
            makeReply(),
          ),
        ).rejects.toThrow('cover upload failed')

        // only the freshly uploaded avatar is removed; old images are untouched
        expect(destroyImage).toHaveBeenCalledTimes(1)
        expect(destroyImage).toHaveBeenCalledWith('fresh-avatar')
        expect(destroyImage).not.toHaveBeenCalledWith('old-avatar')
        expect(destroyImage).not.toHaveBeenCalledWith('old-cover')
        expect(profile.save).not.toHaveBeenCalled()
      })

      it('removes newly uploaded images and keeps old ones when save fails', async () => {
        const profile = makeProfile()
        profile.save = mock(async () => {
          throw new Error('db down')
        })
        const { controller } = makeController(profile)

        await expect(
          controller.update(
            makeCtx(makeFormData({ avatar: makeFile('a.png'), cover: makeFile('c.png') })),
            makeReply(),
          ),
        ).rejects.toThrow('db down')

        expect(destroyImage).toHaveBeenCalledTimes(2)
        expect(destroyImage).toHaveBeenCalledWith('new-user-profiles/avatars')
        expect(destroyImage).toHaveBeenCalledWith('new-user-profiles/covers')
        expect(destroyImage).not.toHaveBeenCalledWith('old-avatar')
        expect(destroyImage).not.toHaveBeenCalledWith('old-cover')
      })

      it('never fails the request when deleting an old image fails', async () => {
        const consoleError = spyOn(console, 'error').mockImplementation(() => {})
        destroyImage.mockImplementation(async () => {
          throw new Error('cloudinary unavailable')
        })

        const profile = makeProfile()
        const { controller } = makeController(profile)
        const reply = makeReply()

        await controller.update(makeCtx(makeFormData({ avatar: makeFile('a.png') })), reply)

        expect(reply.OK).toHaveBeenCalledWith(
          expect.objectContaining({
            success: true,
            message: 'Profile updated successfully',
          }),
        )
        expect(consoleError).toHaveBeenCalledTimes(1)
        expect(String(consoleError.mock.calls[0]![0])).toContain('old-avatar')

        consoleError.mockRestore()
      })

      it('also swallows cleanup errors when rolling back after a failed save', async () => {
        const consoleError = spyOn(console, 'error').mockImplementation(() => {})
        destroyImage.mockImplementation(async () => {
          throw new Error('cleanup failed')
        })

        const profile = makeProfile()
        profile.save = mock(async () => {
          throw new Error('save failed')
        })
        const { controller } = makeController(profile)

        // The original error must be the one that surfaces
        await expect(
          controller.update(makeCtx(makeFormData({ avatar: makeFile('a.png') })), makeReply()),
        ).rejects.toThrow('save failed')

        expect(consoleError).toHaveBeenCalled()
        consoleError.mockRestore()
      })
    })
  })

  describe('verifyToken', () => {
    it('delegates to verifyUser and returns its result', async () => {
      verifyUser.mockResolvedValue({
        id: 'user-1',
        isActive: true,
        role: 'USER',
      })

      const { controller } = makeController(null)

      const result = await controller.verifyToken('token-abc')

      expect(verifyUser).toHaveBeenCalledWith('token-abc')
      expect(result).toEqual({
        id: 'user-1',
        isActive: true,
        role: UserRole.CLIENT,
      })
    })
  })
})
