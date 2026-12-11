import { useSyncExternalStore } from 'react';

const en = {
  ptm: 'Kalasi Maatladukundaam', sessions: 'Morning 9 to 12 and afternoon 1 to 3',
  parent: 'Parent', teacher: 'Teacher', admin: 'Office',
  pinTitle: 'Enter your PIN', pinHelp: 'Class number plus the last 3 digits of your mobile number',
  classNumber: 'Class number', mobileLast3: 'Mobile, last 3 digits', open: 'Open my plan', checking: 'Checking',
  needMobile: 'Two families share this PIN. Please type your 10-digit mobile number too.', mobile10: '10-digit mobile number',
  navPlan: 'My plan', navPass: 'Live pass', signOut: 'Sign out',
  bookTitle: 'Choose your meeting plan', children: 'Your children', desks: '{n} desks', minutes: 'about {n} minutes in all',
  step1: '1. Choose a session', step2: '2. Choose a start time', morning: 'Morning', afternoon: 'Afternoon',
  morningTime: '9 AM to 12 noon', afternoonTime: '1 PM to 3 PM',
  noWait: '{n} desks in a row, no waiting', route: 'Your route', lock: 'Lock this plan', locking: 'Saving',
  slotTaken: 'Another parent just took one of those times. Here are fresh plans.',
  noPlans: 'No full route fits this session. Try the other session.',
  hasPlan: 'You already have a plan starting at {t}.', changePlan: 'Pick a different plan below to replace it.',
  seePass: 'Open live pass', locked: 'Your meetings have started, so the plan is fixed.',
  walk: 'Walk to the {w} wing', PRE_PRIMARY: 'pre-primary', PRIMARY: 'primary', HIGH_SCHOOL: 'high school',
  selected: 'Selected', choose: 'Choose', ends: 'ends {t}',
  passTitle: 'Your live pass', nowMeeting: 'Meeting now', upNext: 'Go next to', freeNow: 'The desk is free. Go now.',
  waitAbout: 'Wait about {n} min', scheduled: 'Planned time {t}', wrapUp: '1 minute left. Please wrap up.',
  progress: '{a} of {b} desks done', attended: 'Attended', now: 'Now', next: 'Next', waiting: 'Waiting',
  skipped: 'Skipped. Ask the teacher', gateTitle: 'PTM exit gate pass', gateOk: 'All meetings done. Show this at the gate.',
  noPlan: 'You have not chosen a plan yet.', choosePlan: 'Choose a plan', loading: 'Loading', retry: 'Try again',
  atDesk: 'Desk', checklist: 'All your meetings, in order',
  leaveNote: '{teacher} ({subjects}) is away today, so {child} does not need to meet this desk.',
  gateFirst: 'Please register at the Welcome desk first. After that, go to the teachers.', gateDone: 'Registered at the Welcome desk at {t}.',
  cancelPlan: 'Cancel my plan', cancelAsk: 'Cancel your whole plan?',
  cancelBody: 'Your {n} meeting times will be given back so other parents can take them. You can choose a new plan any time.',
  cancelYes: 'Yes, cancel my plan', cancelKeep: 'No, keep my plan', cancelling: 'Cancelling',
  cancelledOk: 'Your plan is cancelled. Your times are open for other parents.',
  toastCancel: 'Someone cancelled their plan', toastChange: 'Some times just opened up', toastFree: '{n} times are free now',
  plusMore: '+{n} more', toastSee: 'See open times', toastClose: 'Close',
  justOpened: 'Just opened', justOpenedNote: 'Uses a time someone just gave back',
} as const;

const te: Record<keyof typeof en, string> = {
  ptm: 'కలిసి మాట్లాడుకుందాం', sessions: 'ఉదయం 9 నుంచి 12, మధ్యాహ్నం 1 నుంచి 3',
  parent: 'తల్లిదండ్రులు', teacher: 'ఉపాధ్యాయులు', admin: 'కార్యాలయం',
  pinTitle: 'మీ PIN నమోదు చేయండి', pinHelp: 'తరగతి సంఖ్య + మీ మొబైల్ నంబర్ చివరి 3 అంకెలు',
  classNumber: 'తరగతి సంఖ్య', mobileLast3: 'మొబైల్ చివరి 3 అంకెలు', open: 'నా ప్లాన్ తెరవండి', checking: 'చూస్తున్నాం',
  needMobile: 'ఈ PIN ను రెండు కుటుంబాలు వాడుతున్నాయి. మీ 10 అంకెల మొబైల్ నంబర్ కూడా ఇవ్వండి.', mobile10: '10 అంకెల మొబైల్ నంబర్',
  navPlan: 'నా ప్లాన్', navPass: 'లైవ్ పాస్', signOut: 'లాగ్ అవుట్',
  bookTitle: 'మీ సమావేశ ప్లాన్ ఎంచుకోండి', children: 'మీ పిల్లలు', desks: '{n} డెస్క్‌లు', minutes: 'మొత్తం సుమారు {n} నిమిషాలు',
  step1: '1. సెషన్ ఎంచుకోండి', step2: '2. ప్రారంభ సమయం ఎంచుకోండి', morning: 'ఉదయం', afternoon: 'మధ్యాహ్నం',
  morningTime: '9 నుంచి 12', afternoonTime: '1 నుంచి 3',
  noWait: '{n} డెస్క్‌లు వరుసగా, వేచి ఉండక్కర్లేదు', route: 'మీ మార్గం', lock: 'ఈ ప్లాన్ ను నిర్ధారించండి', locking: 'సేవ్ అవుతోంది',
  slotTaken: 'ఆ సమయాల్లో ఒకటి మరొకరు బుక్ చేశారు. కొత్త ప్లాన్‌లు ఇవి.',
  noPlans: 'ఈ సెషన్‌లో పూర్తి మార్గం లేదు. మరో సెషన్ ప్రయత్నించండి.',
  hasPlan: 'మీకు {t} కి ప్రారంభమయ్యే ప్లాన్ ఉంది.', changePlan: 'మార్చాలంటే కింద వేరే ప్లాన్ ఎంచుకోండి.',
  seePass: 'లైవ్ పాస్ తెరవండి', locked: 'మీ సమావేశాలు మొదలయ్యాయి, ప్లాన్ మార్చలేరు.',
  walk: '{w} విభాగానికి నడవండి', PRE_PRIMARY: 'ప్రీ-ప్రైమరీ', PRIMARY: 'ప్రైమరీ', HIGH_SCHOOL: 'హైస్కూల్',
  selected: 'ఎంచుకున్నారు', choose: 'ఎంచుకోండి', ends: '{t} కి ముగుస్తుంది',
  passTitle: 'మీ లైవ్ పాస్', nowMeeting: 'ఇప్పుడు సమావేశం', upNext: 'తర్వాత వెళ్లాల్సిన చోటు', freeNow: 'డెస్క్ ఖాళీగా ఉంది. ఇప్పుడే వెళ్లండి.',
  waitAbout: 'సుమారు {n} నిమిషాలు వేచి ఉండండి', scheduled: 'ప్లాన్ చేసిన సమయం {t}', wrapUp: '1 నిమిషం మిగిలింది. ముగించండి.',
  progress: '{b} లో {a} డెస్క్‌లు పూర్తయ్యాయి', attended: 'హాజరయ్యారు', now: 'ఇప్పుడు', next: 'తర్వాత', waiting: 'వేచి ఉంది',
  skipped: 'దాటవేశారు. టీచర్‌ను అడగండి', gateTitle: 'PTM నిష్క్రమణ గేట్ పాస్', gateOk: 'అన్ని సమావేశాలు పూర్తయ్యాయి. గేటు వద్ద చూపించండి.',
  noPlan: 'మీరు ఇంకా ప్లాన్ ఎంచుకోలేదు.', choosePlan: 'ప్లాన్ ఎంచుకోండి', loading: 'లోడ్ అవుతోంది', retry: 'మళ్లీ ప్రయత్నించండి',
  atDesk: 'డెస్క్', checklist: 'మీ సమావేశాలన్నీ, వరుసగా',
  leaveNote: '{teacher} ({subjects}) ఈ రోజు సెలవులో ఉన్నారు, కాబట్టి {child} ఈ డెస్క్ వద్ద కలవాల్సిన అవసరం లేదు.',
  gateFirst: 'ముందు స్వాగత డెస్క్ వద్ద నమోదు చేసుకోండి. ఆ తర్వాత ఉపాధ్యాయుల వద్దకు వెళ్లండి.', gateDone: 'స్వాగత డెస్క్ వద్ద {t} కి నమోదు అయింది.',
  cancelPlan: 'నా ప్లాన్ రద్దు చేయండి', cancelAsk: 'మీ మొత్తం ప్లాన్ రద్దు చేయాలా?',
  cancelBody: 'మీ {n} సమావేశ సమయాలు ఇతర తల్లిదండ్రులు తీసుకునేలా తిరిగి ఇవ్వబడతాయి. మీరు ఎప్పుడైనా కొత్త ప్లాన్ ఎంచుకోవచ్చు.',
  cancelYes: 'అవును, రద్దు చేయండి', cancelKeep: 'వద్దు, ప్లాన్ ఉంచండి', cancelling: 'రద్దు అవుతోంది',
  cancelledOk: 'మీ ప్లాన్ రద్దు అయింది. మీ సమయాలు ఇతరులకు అందుబాటులో ఉన్నాయి.',
  toastCancel: 'ఎవరో తమ ప్లాన్ రద్దు చేశారు', toastChange: 'కొన్ని సమయాలు ఖాళీ అయ్యాయి', toastFree: '{n} సమయాలు ఇప్పుడు ఖాళీ',
  plusMore: '+{n} మరిన్ని', toastSee: 'ఖాళీ సమయాలు చూడండి', toastClose: 'మూసివేయండి',
  justOpened: 'ఇప్పుడే ఖాళీ అయింది', justOpenedNote: 'ఎవరో తిరిగి ఇచ్చిన సమయం ఉంది',
};

export type Lang = 'en' | 'te';
export type Key = keyof typeof en;
const LKEY = 'av_lang';
const subs = new Set<() => void>();
const read = (): Lang => (localStorage.getItem(LKEY) === 'te' ? 'te' : 'en');

export function setLang(l: Lang) {
  localStorage.setItem(LKEY, l);
  document.documentElement.lang = l;
  subs.forEach((f) => f());
}
export function useLang() {
  const lang = useSyncExternalStore((cb) => { subs.add(cb); return () => { subs.delete(cb); }; }, read);
  const t = (k: Key, vars: Record<string, string | number> = {}) =>
    (lang === 'te' ? te : en)[k].replace(/\{(\w+)\}/g, (_, v: string) => String(vars[v] ?? '')).replace(lang === 'en' ? /\b1 desks\b/g : /$^/, '1 desk');
  return { lang, t };
}
