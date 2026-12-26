import type { Chart, Profile, Report } from './types'
import { Capacitor } from '@capacitor/core'
import { normalizeBirthDateInput } from './date-input'
import { fetchMobileProfile, fetchMobileReports, saveMobileProfile } from './mobile-api'

// 开发环境由 vite 代理转发 /api → 127.0.0.1:3000，故使用相对路径（同源请求，无 CORS）。
const API_BASE = ''
export const isAndroidApp = Capacitor.getPlatform() === 'android'

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response
  try {
    response = await fetch(`${API_BASE}${path}`, init)
  } catch {
    throw new Error('无法连接本地运势服务，请确认服务已启动后重试')
  }

  const contentType = response.headers.get('content-type') ?? ''
  if (!contentType.toLowerCase().includes('application/json')) {
    if (!response.ok) throw new Error(`请求失败（HTTP ${response.status}）`)
    throw new Error('本地接口返回了网页内容而不是数据，请重新打开应用后重试')
  }

  let body: { error?: string; message?: string } | null
  try {
    body = (await response.json()) as { error?: string; message?: string }
  } catch {
    throw new Error('本地服务返回的数据格式无效，请重启应用后重试')
  }
  if (!response.ok) {
    throw new Error(body?.message ?? body?.error ?? `请求失败（HTTP ${response.status}）`)
  }
  return body as T
}

export interface ProfilePayload {
  profile: Profile | null
  chart: Chart | null
}

export async function fetchProfile(): Promise<ProfilePayload> {
  if (isAndroidApp) return fetchMobileProfile()
  return request<ProfilePayload>('/api/profile')
}

export async function saveProfile(profile: Profile): Promise<{ profile: Profile; chart: Chart }> {
  const normalized = { ...profile, birthDate: normalizeBirthDateInput(profile.birthDate) }
  if (isAndroidApp) return saveMobileProfile(normalized)
  return request<{ profile: Profile; chart: Chart }>('/api/profile', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(normalized),
  })
}

/** 取一段日期区间内的每日报告（含缓存），random 波动固定开启。 */
export async function fetchReports(start: string, end: string): Promise<Report[]> {
  if (isAndroidApp) return fetchMobileReports(start, end)
  const data = await request<{ reports: Report[] }>(`/api/reports?start=${start}&end=${end}&jitter=1`)
  return data.reports
}
