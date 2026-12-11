import { splitClaims, type Review, type Run } from './audit'
import type { Language } from './settings'

export const samples = {
  en: '1. Water always boils at 100 °C, regardless of air pressure.\n2. The average Earth–Moon distance is about 38,400 km.\n3. A survey of ten cyclists proves everyone prefers cycling.\n4. The city reduced traffic by 40%, according to a 2024 report.',
  zh: '1. 水总是在 100 °C 沸腾，与气压无关。\n2. 地球到月球的平均距离约为 38,400 公里。\n3. 一项对十位骑行者的调查证明每个人都更喜欢骑行。\n4. 据一份 2024 年的报告，该市交通流量减少了 40%。',
}

const reviews: Record<Language, Review[]> = {
  en: [
    { summary: 'Boiling point depends on pressure.', findings: [{ severity: 'high', type: 'fact', issue: 'The claim treats a pressure-dependent value as universal.', fix: 'Say that pure water boils at about 100 °C at standard atmospheric pressure.' }] },
    { summary: 'The distance is off by a factor of ten.', findings: [{ severity: 'high', type: 'number', issue: 'The stated average is missing a zero.', fix: 'Use about 384,400 km for the average distance.' }] },
    { summary: 'The conclusion goes beyond the sample.', findings: [{ severity: 'medium', type: 'logic', issue: 'Ten cyclists cannot represent everyone’s travel preferences.', fix: 'Report the result for the surveyed cyclists and describe how they were selected.' }] },
    { summary: 'The source is too vague to identify.', findings: [{ severity: 'low', type: 'citation', issue: 'The report title, publisher, city, and measurement period are missing.', fix: 'Name and link the report, then specify the city and comparison period.' }] },
  ],
  zh: [
    { summary: '沸点取决于气压。', findings: [{ severity: 'high', type: 'fact', issue: '表述将受气压影响的数值视为恒定值。', fix: '改为纯水在标准大气压下的沸点约为 100 °C。' }] },
    { summary: '距离相差约十倍。', findings: [{ severity: 'high', type: 'number', issue: '平均距离少了一位数。', fix: '将平均距离改为约 384,400 公里。' }] },
    { summary: '结论超出了样本范围。', findings: [{ severity: 'medium', type: 'logic', issue: '十位骑行者无法代表所有人的出行偏好。', fix: '仅报告受访骑行者的结果，并说明样本选取方式。' }] },
    { summary: '来源信息不足以定位报告。', findings: [{ severity: 'low', type: 'citation', issue: '缺少报告名称、发布方、城市及统计时段。', fix: '注明报告名称并附链接，同时指明城市及比较时段。' }] },
  ],
}

export function sampleLanguage(draft: string) {
  return (['en', 'zh'] as const).find((language) => samples[language] === draft.trim())
}

export function demoClaims(draftLanguage: Language, reviewLanguage: Language = draftLanguage) {
  const run: Run = { id: 0, mode: 'demo', time: new Date().toISOString(), language: reviewLanguage }
  return splitClaims(samples[draftLanguage]).map((claim, index) => ({
    ...claim, primary: reviews[reviewLanguage][index], run, primaryRun: run, primaryStage: 'done' as const,
  }))
}
