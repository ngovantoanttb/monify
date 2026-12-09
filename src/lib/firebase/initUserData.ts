import { database } from '@/lib/firebase/client'
import { ref, get, set, update, serverTimestamp } from 'firebase/database'
import {
  DEFAULT_ACCOUNTS,
  DEFAULT_SYSTEM_CATEGORIES,
} from '@shared/constants'
import type { User } from 'firebase/auth'
import type { UserProfile, UserRole } from '@shared/types'
import { toSlug } from '@/lib/slug'

/**
 * Đảm bảo hồ sơ người dùng và các ví, danh mục mặc định đã được khởi tạo trong Firebase Realtime Database
 */
export async function ensureUserDataInitialized(
  fbUser: User,
  customDisplayName?: string
): Promise<UserProfile> {
  const uid = fbUser.uid
  const email = fbUser.email || ''
  const displayName = (customDisplayName || fbUser.displayName || email.split('@')[0] || 'Người dùng').slice(0, 60)
  const photoURL = fbUser.photoURL ? fbUser.photoURL.slice(0, 500) : ''
  const providerId = fbUser.providerData?.[0]?.providerId || 'password'
  const isGoogleAccount = providerId === 'google.com'

  const userRef = ref(database, `users/${uid}`)

  // Hồ sơ chuẩn làm fallback an toàn tránh ứng dụng bị treo khi kết nối Realtime Database có độ trễ
  const baseProfile: UserProfile = {
    uid,
    email,
    displayName,
    photoURL: photoURL || null,
    role: 'member',
    status: 'active',
    providerId,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  }

  try {
    const snap = await get(userRef)
    const isNewUser = !snap.exists()

    // Bước 1: Ghi hồ sơ users/$uid nếu chưa tồn tại (Đăng ký mới)
    if (!snap.exists()) {
      const newUserData: Record<string, unknown> = {
        uid,
        email,
        displayName,
        role: 'member',
        status: 'active',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }
      if (photoURL) {
        newUserData.photoURL = photoURL
        if (isGoogleAccount) newUserData.photoURLSource = 'google'
      }
      if (providerId) {
        newUserData.providerId = providerId
      }

      await set(userRef, newUserData)
    } else {
      // Người dùng đã tồn tại (Đăng nhập): Cập nhật thời điểm đăng nhập & thông tin bổ sung nếu chưa có
      // Không ghi đè photoURL/displayName đã được người dùng tùy chỉnh trong RTDB
      const existingVal = snap.val() || {}
      const updateData: Record<string, unknown> = {}
      if (!existingVal.role) updateData.role = 'member'
      if (!existingVal.status) updateData.status = 'active'
      if (!existingVal.createdAt) updateData.createdAt = Date.now()
      if (customDisplayName && existingVal.displayName !== customDisplayName) {
        updateData.displayName = customDisplayName
      }
      // Google can return a refreshed avatar URL on every login. Keep an avatar
      // explicitly selected from the app, but repair stale/missing Google URLs.
      const projectAvatarSelected = existingVal.photoURLSource === 'project'
      if (photoURL && (!projectAvatarSelected && (!('photoURL' in existingVal) || (isGoogleAccount && existingVal.photoURL !== photoURL)))) {
        updateData.photoURL = photoURL
        if (isGoogleAccount) updateData.photoURLSource = 'google'
      }
      if (providerId && !existingVal.providerId) {
        updateData.providerId = providerId
      }

      if (Object.keys(updateData).length > 0) {
        updateData.updatedAt = Date.now()
        await update(userRef, updateData)
      }
    }

    // Bước 2: Kiểm tra và khởi tạo các ví và danh mục mặc định trong financial/$uid
    const accountsRef = ref(database, `financial/${uid}/accounts`)
    const accountsSnap = await get(accountsRef).catch(() => null)

    if (isNewUser && (!accountsSnap || !accountsSnap.exists())) {
      const financialUpdates: Record<string, unknown> = {}

      // Tạo 4 ví mặc định
      DEFAULT_ACCOUNTS.forEach((acc) => {
        const accId = toSlug(acc.name)
        financialUpdates[`accounts/${accId}`] = {
          name: acc.name,
          type: acc.type,
          openingBalance: 0,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }
      })

      // Tạo 13 danh mục mặc định
      DEFAULT_SYSTEM_CATEGORIES.forEach((cat) => {
        const catId = toSlug(cat.name)
        financialUpdates[`categories/${catId}`] = {
          name: cat.name,
          type: cat.type,
          icon: cat.icon,
          color: cat.color,
          isDefault: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }
      })

      await update(ref(database, `financial/${uid}`), financialUpdates).catch((err) => {
        console.warn('[initUserData] Warning seeding financial defaults:', err)
      })
    }

    // Đổi khóa kỹ thuật cũ acc_1/cat_1 thành slug dễ đọc và cập nhật toàn bộ tham chiếu.
    // Đọc lại dữ liệu thực tế từ Realtime Database để đồng bộ chính xác về Store
    const finalSnap = await get(userRef).catch(() => null)
    const dbVal = finalSnap?.val() || {}

    const effectiveRole: UserRole = dbVal?.role === 'admin' ? 'admin' : 'member'

    return {
      uid,
      email: dbVal?.email || email,
      displayName: dbVal?.displayName || displayName,
      photoURL: isGoogleAccount && photoURL && dbVal?.photoURLSource !== 'project'
        ? photoURL
        : dbVal?.photoURL || photoURL || null,
      photoURLSource: dbVal?.photoURLSource === 'project' ? 'project' : (isGoogleAccount ? 'google' : undefined),
      role: effectiveRole,
      status: dbVal?.status || 'active',
      providerId: dbVal?.providerId || providerId,
      createdAt: dbVal?.createdAt || baseProfile.createdAt,
      updatedAt: dbVal?.updatedAt || baseProfile.updatedAt,
    }
  } catch (err: any) {
    console.error('[initUserData] Lỗi cập nhật Realtime Database:', err)
    return baseProfile
  }
}
