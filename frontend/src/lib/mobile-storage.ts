import type { Profile, Report } from './types'

const DATABASE_NAME = 'daily-luck-android'
const DATABASE_VERSION = 1
const PROFILE_KEY = 'current'
const CRYPTO_KEY_NAME = 'profile-encryption-key'

interface EncryptedText {
  ciphertext: string
  iv: string
}

interface StoredProfile {
  name: EncryptedText
  birthDate: string
  birthTime: string
  gender: Profile['gender']
  bloodType: Profile['bloodType']
  phoneTail: EncryptedText
}

type StoreName = 'settings' | 'profile' | 'reports'

let databasePromise: Promise<IDBDatabase> | undefined
let keyPromise: Promise<CryptoKey | null> | undefined
let keyCreationPromise: Promise<CryptoKey> | undefined

function openDatabase(): Promise<IDBDatabase> {
  if (databasePromise) return databasePromise

  const pending = new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('手机本机存储不可用，请更新 Android System WebView 后重试'))
      return
    }

    const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION)
    request.onupgradeneeded = () => {
      const database = request.result
      if (!database.objectStoreNames.contains('settings')) database.createObjectStore('settings')
      if (!database.objectStoreNames.contains('profile')) database.createObjectStore('profile')
      if (!database.objectStoreNames.contains('reports')) database.createObjectStore('reports', { keyPath: 'date' })
    }
    request.onsuccess = () => {
      request.result.onversionchange = () => request.result.close()
      resolve(request.result)
    }
    request.onerror = () => reject(request.error ?? new Error('无法打开手机本机存储'))
    request.onblocked = () => reject(new Error('本机存储正在升级，请关闭其他每日运势页面后重试'))
  })
  databasePromise = pending.catch((error: unknown) => {
    databasePromise = undefined
    throw error
  })

  return databasePromise
}

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('读取手机本机存储失败'))
  })
}

function transactionComplete(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve()
    transaction.onerror = () => reject(transaction.error ?? new Error('写入手机本机存储失败'))
    transaction.onabort = () => reject(transaction.error ?? new Error('本机存储操作已取消'))
  })
}

async function readValue<T>(storeName: StoreName, key: IDBValidKey): Promise<T | undefined> {
  const database = await openDatabase()
  const transaction = database.transaction(storeName, 'readonly')
  const completed = transactionComplete(transaction)
  const request = transaction.objectStore(storeName).get(key)
  const [value] = await Promise.all([requestResult(request), completed.then(() => undefined)])
  return value as T | undefined
}

async function writeValue(storeName: StoreName, value: unknown, key: IDBValidKey): Promise<void> {
  const database = await openDatabase()
  const transaction = database.transaction(storeName, 'readwrite')
  const completed = transactionComplete(transaction)
  transaction.objectStore(storeName).put(value, key)
  await completed
}

function readExistingKey(): Promise<CryptoKey | null> {
  if (!keyPromise) {
    keyPromise = readValue<CryptoKey>('settings', CRYPTO_KEY_NAME).then((key) => key ?? null).catch((error: unknown) => {
      keyPromise = undefined
      throw error
    })
  }
  return keyPromise
}

async function getKeyForEncryption(): Promise<CryptoKey> {
  const existing = await readExistingKey()
  if (existing) return existing
  if (keyCreationPromise) return keyCreationPromise

  keyCreationPromise = (async () => {
    if (!globalThis.crypto?.subtle) {
      throw new Error('本机安全加密不可用，请更新 Android System WebView 后重试')
    }

    const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
    await writeValue('settings', key, CRYPTO_KEY_NAME)
    keyPromise = Promise.resolve(key)
    return key
  })().finally(() => {
    keyCreationPromise = undefined
  })

  return keyCreationPromise
}

async function getKeyForDecryption(): Promise<CryptoKey> {
  const key = await readExistingKey()
  if (!key) throw new Error('本机档案加密密钥缺失，无法解密已保存资料；请重新录入并保存档案')
  return key
}

function toBase64(bytes: Uint8Array): string {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary)
}

function fromBase64(value: string): Uint8Array<ArrayBuffer> {
  const binary = atob(value)
  const bytes = new Uint8Array(new ArrayBuffer(binary.length))
  for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index)
  return bytes
}

async function encryptText(value: string, key: CryptoKey): Promise<EncryptedText> {
  const iv = new Uint8Array(new ArrayBuffer(12))
  crypto.getRandomValues(iv)
  const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(value))
  return { ciphertext: toBase64(new Uint8Array(encrypted)), iv: toBase64(iv) }
}

async function decryptText(value: EncryptedText, key: CryptoKey): Promise<string> {
  try {
    const decrypted = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromBase64(value.iv) }, key, fromBase64(value.ciphertext))
    return new TextDecoder().decode(decrypted)
  } catch {
    throw new Error('本机档案加密数据无法解密，请重新录入并保存档案')
  }
}

export async function loadSavedProfile(): Promise<Profile | null> {
  const stored = await readValue<StoredProfile>('profile', PROFILE_KEY)
  if (!stored) return null

  const key = await getKeyForDecryption()
  const [name, phoneTail] = await Promise.all([
    decryptText(stored.name, key),
    decryptText(stored.phoneTail, key),
  ])
  return {
    name,
    birthDate: stored.birthDate,
    birthTime: stored.birthTime,
    gender: stored.gender,
    bloodType: stored.bloodType,
    phoneTail,
  }
}

export async function saveProfileLocally(profile: Profile): Promise<void> {
  const key = await getKeyForEncryption()
  const [name, phoneTail] = await Promise.all([
    encryptText(profile.name, key),
    encryptText(profile.phoneTail, key),
  ])
  const stored: StoredProfile = {
    name,
    birthDate: profile.birthDate,
    birthTime: profile.birthTime,
    gender: profile.gender,
    bloodType: profile.bloodType,
    phoneTail,
  }

  const database = await openDatabase()
  const transaction = database.transaction(['profile', 'reports'], 'readwrite')
  const completed = transactionComplete(transaction)
  transaction.objectStore('profile').put(stored, PROFILE_KEY)
  transaction.objectStore('reports').clear()
  await completed
}

export async function loadCachedReports(): Promise<Report[]> {
  const database = await openDatabase()
  const transaction = database.transaction('reports', 'readonly')
  const completed = transactionComplete(transaction)
  const request = transaction.objectStore('reports').getAll()
  const [reports] = await Promise.all([requestResult(request), completed.then(() => undefined)])
  return reports as Report[]
}

export async function saveCachedReports(reports: Report[]): Promise<void> {
  if (reports.length === 0) return
  const database = await openDatabase()
  const transaction = database.transaction('reports', 'readwrite')
  const completed = transactionComplete(transaction)
  const store = transaction.objectStore('reports')
  for (const report of reports) store.put(report)
  await completed
}
