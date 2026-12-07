'use client';

/**
 * Language support for agent-facing coaching screens (FR-C.4, FR-5.4).
 *
 * The selected language does two things: it is sent as `language` on coaching checks and
 * Ask the Policy so the API answers in it, and it translates the agent screens below.
 * Admin and oversight screens stay in English. The choice is stored per browser; the API
 * has no endpoint to update `user.language` yet (docs/ADMIN_CONSOLE.md, gap G-14).
 * TODO(FR-5.4): save the choice to the user profile; translate the shell chrome too (G-17).
 */
import * as React from 'react';
import { Language } from '@synaprule/shared';

export type AppLanguage = (typeof Language)[keyof typeof Language];

export const LANGUAGE_OPTIONS: ReadonlyArray<{ value: AppLanguage; label: string; native: string; short: string }> = [
  { value: Language.EN, label: 'English', native: 'English', short: 'EN' },
  { value: Language.UR, label: 'Urdu', native: 'اردو', short: 'اردو' },
  { value: Language.ROMAN_URDU, label: 'Roman Urdu', native: 'Roman Urdu', short: 'Roman' },
];

const STORAGE_KEY = 'synaprule.language';

const en = {
  'common.retry': 'Try again',
  'common.cancel': 'Cancel',
  'common.optional': 'Optional',
  'common.confidence': 'Confidence',
  'common.severity': 'Severity',
  'common.blocking': 'Blocking',
  'common.sources': 'Sources',
  'common.section': 'Section',
  'common.match': 'match',
  'tier.RULES': 'Deterministic rules',
  'tier.CACHE': 'Cached answer',
  'tier.LOCAL': 'Self-hosted model',
  'tier.SMALL': 'Small model',
  'tier.LARGE': 'Large model',

  'agent.greeting': 'Hello, {name}',
  'agent.subtitle': 'Check your work against policy before you submit it, and ask about any rule you are unsure of.',
  'agent.check.title': 'Check a task',
  'agent.check.body': 'Fill in a task form and get flags with the exact policy clause behind each one.',
  'agent.check.cta': 'Start a check',
  'agent.ask.title': 'Ask the Policy',
  'agent.ask.body': 'Ask in English, Urdu or Roman Urdu. Answers cite the clauses they come from.',
  'agent.ask.cta': 'Ask a question',
  'agent.checklist.title': 'Before you submit',
  'agent.checklist.subtitle': 'Active rules your submissions are checked against.',
  'agent.checklist.empty': 'No active rules yet. Your administrator hasn’t published any.',
  'agent.checklist.more': '{count} more rules',
  'agent.recent.title': 'Your recent checks',
  'agent.recent.subtitle': 'Checks you ran in this browser.',
  'agent.recent.empty': 'No checks yet. Results of checks you run will appear here.',
  'agent.recent.flags': '{count} flags',
  'agent.recent.noFlags': 'No flags',

  'submit.title': 'Submit task check',
  'submit.subtitle': 'Rules run first and always win. AI review adds guidance and cites the policy clause for every flag.',
  'submit.taskType': 'Task type',
  'submit.taskType.hint': 'Choose the kind of work you are submitting.',
  'submit.taskType.custom': 'Other task type…',
  'submit.taskType.placeholder': 'e.g. loan_application',
  'submit.fields': 'Task details',
  'submit.fields.hint': 'Fields the active rules for this task look at.',
  'submit.fields.none': 'No rule fields for this task type. Add the details you want checked.',
  'submit.addField': 'Add field',
  'submit.fieldName': 'Field name',
  'submit.value': 'Value',
  'submit.notes': 'Notes for the reviewer',
  'submit.notes.hint': 'Optional. Describe anything unusual about this task.',
  'submit.yes': 'Yes',
  'submit.no': 'No',
  'submit.run': 'Run compliance check',
  'submit.running': 'Checking…',
  'submit.reset': 'Clear form',
  'submit.result.compliant': 'No issues found',
  'submit.result.compliantBody': 'This task meets every active rule we checked.',
  'submit.result.flagged': '{count} issues to fix',
  'submit.result.flaggedBody': 'Fix the highlighted fields, or override a flag with a written justification.',
  'submit.result.flaggedOne': '1 issue to fix',
  'submit.result.settled': 'All flags handled',
  'submit.result.settledBody': 'Every flag on this task has been overridden or sent for review. A compliance officer makes the final decision.',
  'submit.result.abstained': 'Sent for human review',
  'submit.result.abstainedBody': 'The AI wasn’t confident enough to decide, so a compliance officer will review this task.',
  'submit.result.error': 'The check could not finish',
  'submit.result.tier': 'Decided by: {tier}',
  'submit.suggestions': 'Suggestions',
  'submit.generalFlags': 'Other findings',
  'submit.override': 'Override',
  'submit.override.title': 'Override this flag?',
  'submit.override.body': 'Explain why the flag does not apply. High and critical overrides go to a compliance officer for review.',
  'submit.override.label': 'Justification',
  'submit.override.placeholder': 'At least 10 characters, e.g. the customer’s APR was disclosed on the call at 02:14.',
  'submit.override.confirm': 'Submit override',
  'submit.override.blocked': 'This flag blocks submission and can’t be overridden.',
  'submit.override.done': 'Override recorded',
  'submit.override.escalated': 'Sent to a compliance officer for review',
  'submit.flag.status.OPEN': 'Open',
  'submit.flag.status.RESOLVED': 'Resolved',
  'submit.flag.status.OVERRIDDEN': 'Overridden',
  'submit.flag.status.ESCALATED': 'Escalated',
  'submit.flag.status.OVERRIDDEN_AND_REJECTED': 'Override rejected',
  'submit.validation.taskType': 'Choose or enter a task type.',
  'submit.validation.fields': 'Add at least one detail to check.',
  'submit.validation.fieldName': 'Use letters, numbers, dots or underscores.',

  'ask.title': 'Ask the Policy',
  'ask.subtitle': 'Answers come only from your organisation’s policies and always cite their source.',
  'ask.placeholder': 'Ask about a policy, e.g. “What must I disclose before a personal loan?”',
  'ask.send': 'Ask',
  'ask.newChat': 'New conversation',
  'ask.empty.title': 'What would you like to know?',
  'ask.empty.body': 'Try one of these, or type your own question.',
  'ask.example.1': 'What must I disclose before offering a personal loan?',
  'ask.example.2': 'When do I need to verify a customer’s source of funds?',
  'ask.example.3': 'How long do I have to respond to a customer complaint?',
  'ask.thinking': 'Searching your policies…',
  'ask.declined': 'Outside your policies',
  'ask.abstained': 'Low confidence — check with a compliance officer',
  'ask.followUps': 'Related questions',
  'ask.you': 'You',
  'ask.assistant': 'Policy assistant',
  'ask.error': 'The question could not be answered.',
  'ask.validation': 'Write a question of at least 2 characters.',
} as const;

export type MessageKey = keyof typeof en;
type Dictionary = Record<MessageKey, string>;

const ur: Dictionary = {
  'common.retry': 'دوبارہ کوشش کریں',
  'common.cancel': 'منسوخ کریں',
  'common.optional': 'اختیاری',
  'common.confidence': 'اعتماد',
  'common.severity': 'شدت',
  'common.blocking': 'رکاوٹ',
  'common.sources': 'حوالہ جات',
  'common.section': 'شق',
  'common.match': 'مطابقت',
  'tier.RULES': 'طے شدہ اصول',
  'tier.CACHE': 'محفوظ شدہ جواب',
  'tier.LOCAL': 'اندرونی ماڈل',
  'tier.SMALL': 'چھوٹا ماڈل',
  'tier.LARGE': 'بڑا ماڈل',

  'agent.greeting': 'السلام علیکم، {name}',
  'agent.subtitle': 'جمع کرانے سے پہلے اپنا کام پالیسی کے مطابق جانچیں، اور کسی بھی اصول کے بارے میں سوال پوچھیں۔',
  'agent.check.title': 'کام کی جانچ',
  'agent.check.body': 'کام کا فارم بھریں اور ہر نشاندہی کے ساتھ متعلقہ پالیسی شق دیکھیں۔',
  'agent.check.cta': 'جانچ شروع کریں',
  'agent.ask.title': 'پالیسی سے پوچھیں',
  'agent.ask.body': 'انگریزی، اردو یا رومن اردو میں پوچھیں۔ جوابات اپنی شقوں کا حوالہ دیتے ہیں۔',
  'agent.ask.cta': 'سوال پوچھیں',
  'agent.checklist.title': 'جمع کرانے سے پہلے',
  'agent.checklist.subtitle': 'فعال اصول جن پر آپ کا کام جانچا جاتا ہے۔',
  'agent.checklist.empty': 'ابھی کوئی فعال اصول نہیں۔ آپ کے منتظم نے کوئی اصول شائع نہیں کیا۔',
  'agent.checklist.more': 'مزید {count} اصول',
  'agent.recent.title': 'آپ کی حالیہ جانچیں',
  'agent.recent.subtitle': 'اس براؤزر میں کی گئی جانچیں۔',
  'agent.recent.empty': 'ابھی کوئی جانچ نہیں۔ آپ کی جانچوں کے نتائج یہاں نظر آئیں گے۔',
  'agent.recent.flags': '{count} نشاندہیاں',
  'agent.recent.noFlags': 'کوئی نشاندہی نہیں',

  'submit.title': 'کام کی جانچ جمع کرائیں',
  'submit.subtitle': 'اصول پہلے چلتے ہیں اور ہمیشہ فیصلہ کن ہوتے ہیں۔ اے آئی رہنمائی دیتا ہے اور ہر نشاندہی کے لیے پالیسی شق کا حوالہ دیتا ہے۔',
  'submit.taskType': 'کام کی قسم',
  'submit.taskType.hint': 'جو کام آپ جمع کرا رہے ہیں اس کی قسم منتخب کریں۔',
  'submit.taskType.custom': 'دوسری قسم…',
  'submit.taskType.placeholder': 'مثلاً loan_application',
  'submit.fields': 'کام کی تفصیلات',
  'submit.fields.hint': 'وہ خانے جنہیں اس کام کے فعال اصول دیکھتے ہیں۔',
  'submit.fields.none': 'اس قسم کے لیے کوئی اصولی خانہ نہیں۔ جانچ کے لیے تفصیلات شامل کریں۔',
  'submit.addField': 'خانہ شامل کریں',
  'submit.fieldName': 'خانے کا نام',
  'submit.value': 'قدر',
  'submit.notes': 'ریویور کے لیے نوٹ',
  'submit.notes.hint': 'اختیاری۔ اس کام میں کوئی غیر معمولی بات ہو تو لکھیں۔',
  'submit.yes': 'ہاں',
  'submit.no': 'نہیں',
  'submit.run': 'تعمیل کی جانچ کریں',
  'submit.running': 'جانچ جاری ہے…',
  'submit.reset': 'فارم صاف کریں',
  'submit.result.compliant': 'کوئی مسئلہ نہیں ملا',
  'submit.result.compliantBody': 'یہ کام تمام جانچے گئے فعال اصولوں پر پورا اترتا ہے۔',
  'submit.result.flagged': '{count} مسائل درست کرنے ہیں',
  'submit.result.flaggedBody': 'نشان زدہ خانے درست کریں، یا تحریری جواز کے ساتھ نشاندہی کو رد کریں۔',
  'submit.result.flaggedOne': '1 مسئلہ درست کرنا ہے',
  'submit.result.settled': 'تمام نشاندہیاں نمٹا دی گئیں',
  'submit.result.settledBody': 'اس کام کی ہر نشاندہی رد کر دی گئی ہے یا جائزے کے لیے بھیج دی گئی ہے۔ حتمی فیصلہ تعمیلی افسر کرے گا۔',
  'submit.result.abstained': 'انسانی جائزے کے لیے بھیج دیا گیا',
  'submit.result.abstainedBody': 'اے آئی فیصلے کے لیے کافی پُراعتماد نہیں تھا، اس لیے تعمیلی افسر اس کام کا جائزہ لے گا۔',
  'submit.result.error': 'جانچ مکمل نہیں ہو سکی',
  'submit.result.tier': 'فیصلہ: {tier}',
  'submit.suggestions': 'تجاویز',
  'submit.generalFlags': 'دیگر نتائج',
  'submit.override': 'رد کریں',
  'submit.override.title': 'یہ نشاندہی رد کریں؟',
  'submit.override.body': 'وضاحت کریں کہ یہ نشاندہی کیوں لاگو نہیں ہوتی۔ زیادہ اور سنگین درجے کی نشاندہیاں تعمیلی افسر کے جائزے میں جاتی ہیں۔',
  'submit.override.label': 'جواز',
  'submit.override.placeholder': 'کم از کم 10 حروف، مثلاً گاہک کو کال پر 02:14 پر شرح سود بتا دی گئی تھی۔',
  'submit.override.confirm': 'رد کرنا جمع کرائیں',
  'submit.override.blocked': 'یہ نشاندہی جمع کرانے سے روکتی ہے اور رد نہیں کی جا سکتی۔',
  'submit.override.done': 'رد کرنا درج ہو گیا',
  'submit.override.escalated': 'تعمیلی افسر کے جائزے کے لیے بھیج دیا گیا',
  'submit.flag.status.OPEN': 'کھلی',
  'submit.flag.status.RESOLVED': 'حل شدہ',
  'submit.flag.status.OVERRIDDEN': 'رد شدہ',
  'submit.flag.status.ESCALATED': 'آگے بھیجی گئی',
  'submit.flag.status.OVERRIDDEN_AND_REJECTED': 'رد کرنا مسترد',
  'submit.validation.taskType': 'کام کی قسم منتخب کریں یا لکھیں۔',
  'submit.validation.fields': 'جانچ کے لیے کم از کم ایک تفصیل شامل کریں۔',
  'submit.validation.fieldName': 'حروف، اعداد، نقطے یا انڈر اسکور استعمال کریں۔',

  'ask.title': 'پالیسی سے پوچھیں',
  'ask.subtitle': 'جوابات صرف آپ کے ادارے کی پالیسیوں سے آتے ہیں اور ہمیشہ اپنا ماخذ بتاتے ہیں۔',
  'ask.placeholder': 'پالیسی کے بارے میں پوچھیں، مثلاً ”ذاتی قرض سے پہلے مجھے کیا بتانا ضروری ہے؟“',
  'ask.send': 'پوچھیں',
  'ask.newChat': 'نئی گفتگو',
  'ask.empty.title': 'آپ کیا جاننا چاہتے ہیں؟',
  'ask.empty.body': 'ان میں سے کوئی آزمائیں، یا اپنا سوال لکھیں۔',
  'ask.example.1': 'ذاتی قرض کی پیشکش سے پہلے مجھے کیا بتانا ضروری ہے؟',
  'ask.example.2': 'گاہک کے ذرائع آمدن کی تصدیق کب ضروری ہے؟',
  'ask.example.3': 'گاہک کی شکایت کا جواب دینے کے لیے کتنا وقت ہے؟',
  'ask.thinking': 'آپ کی پالیسیوں میں تلاش جاری ہے…',
  'ask.declined': 'آپ کی پالیسیوں سے باہر',
  'ask.abstained': 'کم اعتماد — تعمیلی افسر سے تصدیق کریں',
  'ask.followUps': 'متعلقہ سوالات',
  'ask.you': 'آپ',
  'ask.assistant': 'پالیسی معاون',
  'ask.error': 'سوال کا جواب نہیں دیا جا سکا۔',
  'ask.validation': 'کم از کم 2 حروف کا سوال لکھیں۔',
};

const romanUrdu: Dictionary = {
  'common.retry': 'Dobara koshish karein',
  'common.cancel': 'Mansookh karein',
  'common.optional': 'Ikhtiyari',
  'common.confidence': 'Aitmaad',
  'common.severity': 'Shiddat',
  'common.blocking': 'Rukawat',
  'common.sources': 'Hawalay',
  'common.section': 'Shiq',
  'common.match': 'mutabiqat',
  'tier.RULES': 'Tay-shuda rules',
  'tier.CACHE': 'Mehfooz jawab',
  'tier.LOCAL': 'Andaruni model',
  'tier.SMALL': 'Chhota model',
  'tier.LARGE': 'Bara model',

  'agent.greeting': 'Assalam o Alaikum, {name}',
  'agent.subtitle': 'Jama karwane se pehle apna kaam policy ke mutabiq check karein, aur kisi bhi rule ke baare mein sawal poochein.',
  'agent.check.title': 'Kaam check karein',
  'agent.check.body': 'Task form bharein aur har flag ke saath us ki policy shiq dekhein.',
  'agent.check.cta': 'Check shuru karein',
  'agent.ask.title': 'Policy se poochein',
  'agent.ask.body': 'English, Urdu ya Roman Urdu mein poochein. Jawab apni shiqon ka hawala dete hain.',
  'agent.ask.cta': 'Sawal poochein',
  'agent.checklist.title': 'Jama karwane se pehle',
  'agent.checklist.subtitle': 'Active rules jin par aap ka kaam check hota hai.',
  'agent.checklist.empty': 'Abhi koi active rule nahin. Aap ke admin ne koi rule publish nahin kiya.',
  'agent.checklist.more': '{count} mazeed rules',
  'agent.recent.title': 'Aap ke haaliya checks',
  'agent.recent.subtitle': 'Is browser mein kiye gaye checks.',
  'agent.recent.empty': 'Abhi koi check nahin. Aap ke checks ke nataij yahan nazar aayenge.',
  'agent.recent.flags': '{count} flags',
  'agent.recent.noFlags': 'Koi flag nahin',

  'submit.title': 'Task check jama karein',
  'submit.subtitle': 'Rules pehle chalte hain aur hamesha faisla-kun hote hain. AI rehnumai deta hai aur har flag ke liye policy shiq batata hai.',
  'submit.taskType': 'Kaam ki qism',
  'submit.taskType.hint': 'Jo kaam aap jama kar rahe hain us ki qism chunein.',
  'submit.taskType.custom': 'Doosri qism…',
  'submit.taskType.placeholder': 'maslan loan_application',
  'submit.fields': 'Kaam ki tafseelat',
  'submit.fields.hint': 'Woh khaanay jinhein is kaam ke active rules dekhte hain.',
  'submit.fields.none': 'Is qism ke liye koi rule field nahin. Check ke liye tafseelat shamil karein.',
  'submit.addField': 'Field shamil karein',
  'submit.fieldName': 'Field ka naam',
  'submit.value': 'Qadar',
  'submit.notes': 'Reviewer ke liye notes',
  'submit.notes.hint': 'Ikhtiyari. Is kaam mein koi ghair maamooli baat ho to likhein.',
  'submit.yes': 'Haan',
  'submit.no': 'Nahin',
  'submit.run': 'Compliance check chalayein',
  'submit.running': 'Check ho raha hai…',
  'submit.reset': 'Form saaf karein',
  'submit.result.compliant': 'Koi masla nahin mila',
  'submit.result.compliantBody': 'Yeh kaam tamam check kiye gaye active rules par poora utarta hai.',
  'submit.result.flagged': '{count} masail theek karne hain',
  'submit.result.flaggedBody': 'Nishan-zada fields theek karein, ya likhi hui wajah ke saath flag override karein.',
  'submit.result.flaggedOne': '1 masla theek karna hai',
  'submit.result.settled': 'Tamam flags nimta diye gaye',
  'submit.result.settledBody': 'Is kaam ka har flag override ho chuka hai ya review ke liye bhej diya gaya hai. Aakhri faisla compliance officer karega.',
  'submit.result.abstained': 'Insani review ke liye bhej diya gaya',
  'submit.result.abstainedBody': 'AI faislay ke liye kaafi pur-aitmaad nahin tha, is liye compliance officer is kaam ka review karega.',
  'submit.result.error': 'Check mukammal nahin ho saka',
  'submit.result.tier': 'Faisla: {tier}',
  'submit.suggestions': 'Tajaweez',
  'submit.generalFlags': 'Deegar nataij',
  'submit.override': 'Override',
  'submit.override.title': 'Yeh flag override karein?',
  'submit.override.body': 'Wazahat karein ke yeh flag kyun laagu nahin hota. High aur critical overrides compliance officer ke review mein jaate hain.',
  'submit.override.label': 'Wajah',
  'submit.override.placeholder': 'Kam az kam 10 huroof, maslan customer ko call par 02:14 par APR bata diya gaya tha.',
  'submit.override.confirm': 'Override jama karein',
  'submit.override.blocked': 'Yeh flag jama karne se rokta hai aur override nahin ho sakta.',
  'submit.override.done': 'Override darj ho gaya',
  'submit.override.escalated': 'Compliance officer ke review ke liye bhej diya gaya',
  'submit.flag.status.OPEN': 'Khula',
  'submit.flag.status.RESOLVED': 'Hal shuda',
  'submit.flag.status.OVERRIDDEN': 'Override shuda',
  'submit.flag.status.ESCALATED': 'Aagay bheja gaya',
  'submit.flag.status.OVERRIDDEN_AND_REJECTED': 'Override mustarad',
  'submit.validation.taskType': 'Kaam ki qism chunein ya likhein.',
  'submit.validation.fields': 'Check ke liye kam az kam aik tafseel shamil karein.',
  'submit.validation.fieldName': 'Huroof, numbers, dots ya underscores istemal karein.',

  'ask.title': 'Policy se poochein',
  'ask.subtitle': 'Jawab sirf aap ke idaray ki policies se aate hain aur hamesha apna maakhaz batate hain.',
  'ask.placeholder': 'Policy ke baare mein poochein, maslan “Personal loan se pehle mujhe kya batana zaroori hai?”',
  'ask.send': 'Poochein',
  'ask.newChat': 'Nayi guftagu',
  'ask.empty.title': 'Aap kya jaanna chahte hain?',
  'ask.empty.body': 'In mein se koi aazmaayein, ya apna sawal likhein.',
  'ask.example.1': 'Personal loan offer karne se pehle mujhe kya batana zaroori hai?',
  'ask.example.2': 'Customer ke source of funds ki tasdeeq kab zaroori hai?',
  'ask.example.3': 'Customer complaint ka jawab dene ke liye kitna waqt hai?',
  'ask.thinking': 'Aap ki policies mein talaash jaari hai…',
  'ask.declined': 'Aap ki policies se bahar',
  'ask.abstained': 'Kam aitmaad — compliance officer se tasdeeq karein',
  'ask.followUps': 'Mutaliqa sawalat',
  'ask.you': 'Aap',
  'ask.assistant': 'Policy assistant',
  'ask.error': 'Sawal ka jawab nahin diya ja saka.',
  'ask.validation': 'Kam az kam 2 huroof ka sawal likhein.',
};

const DICTIONARIES: Record<AppLanguage, Dictionary> = {
  [Language.EN]: en,
  [Language.UR]: ur,
  [Language.ROMAN_URDU]: romanUrdu,
};

export function translate(language: AppLanguage, key: MessageKey, vars?: Record<string, string | number>): string {
  const template = DICTIONARIES[language]?.[key] ?? en[key];
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (_, name: string) => String(vars[name] ?? `{${name}}`));
}

export function isLanguage(value: unknown): value is AppLanguage {
  return value === Language.EN || value === Language.UR || value === Language.ROMAN_URDU;
}

interface LanguageContextValue {
  language: AppLanguage;
  setLanguage: (language: AppLanguage) => void;
  t: (key: MessageKey, vars?: Record<string, string | number>) => string;
  /** HTML `lang` attribute value (`roman_urdu` is Latin-script Urdu). */
  htmlLang: string;
  dir: 'ltr' | 'rtl';
}

const LanguageContext = React.createContext<LanguageContextValue | null>(null);

export function LanguageProvider({ initial, children }: { initial: AppLanguage; children: React.ReactNode }) {
  const [language, setLanguageState] = React.useState<AppLanguage>(initial);

  React.useEffect(() => {
    try {
      const stored = window.localStorage.getItem(STORAGE_KEY);
      if (isLanguage(stored)) setLanguageState(stored);
    } catch {
      // storage unavailable
    }
  }, []);

  const setLanguage = React.useCallback((next: AppLanguage) => {
    setLanguageState(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // storage unavailable; the choice still applies to this page view
    }
  }, []);

  const value = React.useMemo<LanguageContextValue>(
    () => ({
      language,
      setLanguage,
      t: (key, vars) => translate(language, key, vars),
      htmlLang: language === Language.UR ? 'ur' : language === Language.ROMAN_URDU ? 'ur-Latn' : 'en',
      dir: language === Language.UR ? 'rtl' : 'ltr',
    }),
    [language, setLanguage],
  );

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
}

export function useLanguage(): LanguageContextValue {
  const value = React.useContext(LanguageContext);
  if (!value) throw new Error('useLanguage must be used inside <LanguageProvider>');
  return value;
}

/** `lang`/`dir` for content returned by the API in a given language (answers, flag reasons). */
export function contentLangProps(language: AppLanguage): { lang: string; dir: 'auto' } {
  // dir="auto" because API text (rule messages, suggestions, notices) is not always in the
  // requested language; the browser then picks the direction from the text itself.
  if (language === Language.UR) return { lang: 'ur', dir: 'auto' };
  if (language === Language.ROMAN_URDU) return { lang: 'ur-Latn', dir: 'auto' };
  return { lang: 'en', dir: 'auto' };
}
