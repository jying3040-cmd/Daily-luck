import {
  buildChart,
  buildReport,
  dateKey,
  shiftDate,
  type Profile as FortuneProfile,
} from '../../../server/src/fortune'
import { isBirthTime, isBloodType, isDateKey, isGender } from '../../../server/src/validate'
import { normalizeBirthDateInput } from './date-input'
import { loadCachedReports, loadSavedProfile, saveCachedReports, saveProfileLocally } from './mobile-storage'
import type { Chart, Profile, Report } from './types'

const FIRST_BIRTH_DATE = '1900-01-01'

function normalizeProfile(input: Profile): Profile {
  const birthDate = normalizeBirthDateInput(input.birthDate)
  if (!isDateKey(birthDate) || birthDate < FIRST_BIRTH_DATE || birthDate > dateKey(new Date())) {
    throw new Error('出生日期必须是真实日期，范围为 1900-01-01 至今天')
  }

  const birthTime = input.birthTime?.trim() ?? '12:00'
  if (!isBirthTime(birthTime)) throw new Error('出生时辰必须是 HH:mm（00:00 至 23:59）')

  const phoneTail = input.phoneTail ?? ''
  if (typeof phoneTail !== 'string' || !/^\d{0,4}$/.test(phoneTail)) {
    throw new Error('手机尾号只能填写最多 4 位数字')
  }

  return {
    name: typeof input.name === 'string' ? input.name.trim().slice(0, 30) : '',
    birthDate,
    birthTime,
    gender: isGender(input.gender) ? input.gender : 'unknown',
    bloodType: isBloodType(input.bloodType) ? input.bloodType : '',
    phoneTail,
  }
}

export async function fetchMobileProfile(): Promise<{ profile: Profile | null; chart: Chart | null }> {
  const profile = await loadSavedProfile()
  return {
    profile,
    chart: profile ? (buildChart(profile as FortuneProfile) as Chart) : null,
  }
}

export async function saveMobileProfile(input: Profile): Promise<{ profile: Profile; chart: Chart }> {
  const profile = normalizeProfile(input)
  const chart = buildChart(profile as FortuneProfile) as Chart
  await saveProfileLocally(profile)
  return { profile, chart }
}

export async function fetchMobileReports(start: string, end: string): Promise<Report[]> {
  if (!isDateKey(start) || !isDateKey(end)) throw new Error('start/end 必须是真实的 YYYY-MM-DD 日期')
  if (start > end) throw new Error('start 不能晚于 end')

  const startParts = start.split('-').map(Number)
  const endParts = end.split('-').map(Number)
  const dayCount = (Date.UTC(endParts[0], endParts[1] - 1, endParts[2]) - Date.UTC(startParts[0], startParts[1] - 1, startParts[2])) / 86_400_000 + 1
  if (dayCount > 366) throw new Error('单次最多查询 366 天')

  const profile = await loadSavedProfile()
  if (!profile) throw new Error('尚未保存个人档案，请先填写并保存资料')

  const dates: string[] = []
  for (let current = start; current <= end; current = shiftDate(current, 1)) dates.push(current)

  const cached = new Map((await loadCachedReports()).map((report) => [report.date, report]))
  const generated: Report[] = []
  for (const date of dates) {
    if (cached.has(date)) continue
    const report = buildReport(date, profile as FortuneProfile, true) as Report
    cached.set(date, report)
    generated.push(report)
  }
  await saveCachedReports(generated)

  return dates.map((date) => cached.get(date)).filter((report): report is Report => report !== undefined)
}
