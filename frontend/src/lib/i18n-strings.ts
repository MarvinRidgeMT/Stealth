/** Exam strings in English, Spanish and Hindi. Pure data: no React, so it can be unit-tested. */
export type Lang = "en" | "es" | "hi";

export const LANGS: { code: Lang; name: string; speech: string }[] = [
  { code: "en", name: "English", speech: "en-US" },
  { code: "es", name: "Español", speech: "es-ES" },
  { code: "hi", name: "हिन्दी", speech: "hi-IN" },
];

export const SPEECH_LANG: Record<Lang, string> = { en: "en-US", es: "es-ES", hi: "hi-IN" };

export const STORAGE_KEY = "motorprint.lang";

/** Exam strings. Spoken and shown. Keep sentences short and plain. */
const en = {
  "lang.label": "Language",
  "exam.title": "Full movement check",
  "exam.lead":
    "Five hand movements for each hand, 10 seconds each, then a short voice task. About 4 minutes. The camera and microphone stay on this device and nothing is recorded.",
  "exam.hands": "Which hands?",
  "exam.hands.both": "Both hands",
  "exam.hands.right": "Right hand only",
  "exam.hands.left": "Left hand only",
  "exam.voiceToggle": "Read the instructions out loud",
  "exam.noVoice": "This device has no voice for this language. Read the instructions on screen.",
  "exam.start": "Turn on camera and begin",
  "exam.step": "Step {n} of {total}",
  "exam.right": "right hand",
  "exam.left": "left hand",
  "exam.begin": "Start this movement",
  "exam.skip": "Skip this step",
  "exam.next": "Next step",
  "exam.redo": "Do it again",
  "exam.stop": "Stop and go back",
  "exam.go": "Go",
  "exam.stopNow": "Stop. Well done.",
  "exam.startingIn": "Starting in three.",
  "exam.secondsLeft": "Seconds left",
  "exam.count": "Movements counted",
  "exam.steadiness": "Hand steadiness",
  "exam.steady": "Steady",
  "exam.someMovement": "Some shaking",
  "exam.moreMovement": "More shaking",
  "exam.measuring": "Measuring…",
  "task.tap": "Finger tapping",
  "task.tap.say": "Tap your index finger and thumb together, as fast and as wide as you can.",
  "task.openclose": "Open and close your hand",
  "task.openclose.say": "Open your hand fully, then make a fist. Repeat as fast and as fully as you can.",
  "task.pronation": "Turn your palm",
  "task.pronation.say": "Hold your arm out and turn your palm up, then down. Repeat as fast and as fully as you can.",
  "task.tremor_rest": "Hand at rest",
  "task.tremor_rest.say": "Rest your hand on your lap or the table, in view of the camera. Relax and keep still.",
  "task.tremor_postural": "Hand held out",
  "task.tremor_postural.say": "Hold your hand out straight in front of the camera, fingers apart. Keep it as still as you can.",
  "task.voice": "Say pa-ta-ka",
  "task.voice.say": "Take a breath, then say pa-ta-ka over and over, as fast and as clearly as you can, until the timer ends.",
  "voice.mic": "Turn on microphone",
  "voice.listening": "Listening",
  "voice.private": "The sound is measured on this device and then discarded. It is never recorded or uploaded.",
  "summary.title": "Your results",
  "summary.save": "Save to my record",
  "summary.saved": "Saved. Only the measurements were sent, never video or sound.",
  "summary.queued": "You are offline. The measurements are saved on this device and will be sent when you are back online.",
  "summary.open": "Open my record",
  "summary.again": "Start a new check",
};

export type Key = keyof typeof en;
type Dict = Record<Key, string>;

const es: Dict = {
  "lang.label": "Idioma",
  "exam.title": "Revisión completa de movimiento",
  "exam.lead":
    "Cinco movimientos de la mano para cada mano, 10 segundos cada uno, y luego una tarea de voz corta. Unos 4 minutos. La cámara y el micrófono se quedan en este dispositivo y no se graba nada.",
  "exam.hands": "¿Qué manos?",
  "exam.hands.both": "Las dos manos",
  "exam.hands.right": "Solo la mano derecha",
  "exam.hands.left": "Solo la mano izquierda",
  "exam.voiceToggle": "Leer las instrucciones en voz alta",
  "exam.noVoice": "Este dispositivo no tiene voz para este idioma. Lea las instrucciones en la pantalla.",
  "exam.start": "Encender la cámara y empezar",
  "exam.step": "Paso {n} de {total}",
  "exam.right": "mano derecha",
  "exam.left": "mano izquierda",
  "exam.begin": "Empezar este movimiento",
  "exam.skip": "Saltar este paso",
  "exam.next": "Siguiente paso",
  "exam.redo": "Hacerlo otra vez",
  "exam.stop": "Parar y volver",
  "exam.go": "Ya",
  "exam.stopNow": "Pare. Muy bien.",
  "exam.startingIn": "Empezamos en tres.",
  "exam.secondsLeft": "Segundos restantes",
  "exam.count": "Movimientos contados",
  "exam.steadiness": "Estabilidad de la mano",
  "exam.steady": "Estable",
  "exam.someMovement": "Algo de temblor",
  "exam.moreMovement": "Más temblor",
  "exam.measuring": "Midiendo…",
  "task.tap": "Golpeteo de dedos",
  "task.tap.say": "Junte el dedo índice y el pulgar, lo más rápido y lo más abierto que pueda.",
  "task.openclose": "Abrir y cerrar la mano",
  "task.openclose.say": "Abra la mano por completo y luego cierre el puño. Repita lo más rápido y completo que pueda.",
  "task.pronation": "Girar la palma",
  "task.pronation.say": "Extienda el brazo y gire la palma hacia arriba y hacia abajo. Repita lo más rápido y completo que pueda.",
  "task.tremor_rest": "Mano en reposo",
  "task.tremor_rest.say": "Apoye la mano en las piernas o en la mesa, a la vista de la cámara. Relájese y quédese quieto.",
  "task.tremor_postural": "Mano extendida",
  "task.tremor_postural.say": "Extienda la mano frente a la cámara, con los dedos separados. Manténgala lo más quieta que pueda.",
  "task.voice": "Diga pa-ta-ka",
  "task.voice.say": "Respire y diga pa-ta-ka una y otra vez, lo más rápido y claro que pueda, hasta que termine el tiempo.",
  "voice.mic": "Encender el micrófono",
  "voice.listening": "Escuchando",
  "voice.private": "El sonido se mide en este dispositivo y luego se descarta. Nunca se graba ni se envía.",
  "summary.title": "Sus resultados",
  "summary.save": "Guardar en mi registro",
  "summary.saved": "Guardado. Solo se enviaron las mediciones, nunca video ni sonido.",
  "summary.queued": "No hay conexión. Las mediciones se guardaron en este dispositivo y se enviarán cuando vuelva la conexión.",
  "summary.open": "Abrir mi registro",
  "summary.again": "Empezar una revisión nueva",
};

const hi: Dict = {
  "lang.label": "भाषा",
  "exam.title": "पूरी गतिविधि जाँच",
  "exam.lead":
    "हर हाथ के लिए पाँच हाथ की गतिविधियाँ, हर एक 10 सेकंड, फिर आवाज़ का एक छोटा काम। लगभग 4 मिनट। कैमरा और माइक्रोफ़ोन इसी डिवाइस पर रहते हैं और कुछ भी रिकॉर्ड नहीं होता।",
  "exam.hands": "कौन से हाथ?",
  "exam.hands.both": "दोनों हाथ",
  "exam.hands.right": "सिर्फ़ दायाँ हाथ",
  "exam.hands.left": "सिर्फ़ बायाँ हाथ",
  "exam.voiceToggle": "निर्देश ज़ोर से पढ़ें",
  "exam.noVoice": "इस डिवाइस पर इस भाषा की आवाज़ नहीं है। स्क्रीन पर निर्देश पढ़ें।",
  "exam.start": "कैमरा चालू करें और शुरू करें",
  "exam.step": "चरण {n} / {total}",
  "exam.right": "दायाँ हाथ",
  "exam.left": "बायाँ हाथ",
  "exam.begin": "यह गतिविधि शुरू करें",
  "exam.skip": "यह चरण छोड़ें",
  "exam.next": "अगला चरण",
  "exam.redo": "फिर से करें",
  "exam.stop": "रोकें और वापस जाएँ",
  "exam.go": "शुरू",
  "exam.stopNow": "रुकिए। बहुत अच्छा।",
  "exam.startingIn": "तीन में शुरू।",
  "exam.secondsLeft": "बचे हुए सेकंड",
  "exam.count": "गिनी गई गतिविधियाँ",
  "exam.steadiness": "हाथ की स्थिरता",
  "exam.steady": "स्थिर",
  "exam.someMovement": "थोड़ा कंपन",
  "exam.moreMovement": "ज़्यादा कंपन",
  "exam.measuring": "माप रहे हैं…",
  "task.tap": "उंगली थपथपाना",
  "task.tap.say": "तर्जनी उंगली और अंगूठे को जितना तेज़ और जितना खोलकर हो सके, आपस में मिलाइए।",
  "task.openclose": "हाथ खोलना और बंद करना",
  "task.openclose.say": "हाथ पूरा खोलिए, फिर मुट्ठी बनाइए। जितना तेज़ और पूरा हो सके, दोहराइए।",
  "task.pronation": "हथेली घुमाना",
  "task.pronation.say": "बाँह आगे कीजिए और हथेली ऊपर, फिर नीचे घुमाइए। जितना तेज़ और पूरा हो सके, दोहराइए।",
  "task.tremor_rest": "आराम में हाथ",
  "task.tremor_rest.say": "हाथ को गोद या मेज़ पर कैमरे के सामने रखिए। आराम से स्थिर रहिए।",
  "task.tremor_postural": "आगे फैला हुआ हाथ",
  "task.tremor_postural.say": "हाथ को कैमरे के सामने सीधा आगे रखिए, उंगलियाँ अलग। जितना हो सके स्थिर रखिए।",
  "task.voice": "पा-टा-का बोलिए",
  "task.voice.say": "साँस लीजिए, फिर समय खत्म होने तक जितना तेज़ और साफ़ हो सके, पा-टा-का बार-बार बोलिए।",
  "voice.mic": "माइक्रोफ़ोन चालू करें",
  "voice.listening": "सुन रहे हैं",
  "voice.private": "आवाज़ इसी डिवाइस पर मापी जाती है और फिर हटा दी जाती है। इसे कभी रिकॉर्ड या अपलोड नहीं किया जाता।",
  "summary.title": "आपके नतीजे",
  "summary.save": "मेरे रिकॉर्ड में सहेजें",
  "summary.saved": "सहेजा गया। सिर्फ़ माप भेजे गए, वीडियो या आवाज़ कभी नहीं।",
  "summary.queued": "आप ऑफ़लाइन हैं। माप इस डिवाइस पर सहेजे गए हैं और ऑनलाइन होने पर भेजे जाएँगे।",
  "summary.open": "मेरा रिकॉर्ड खोलें",
  "summary.again": "नई जाँच शुरू करें",
};

export const DICT: Record<Lang, Dict> = { en, es, hi };

export function translate(lang: Lang, key: Key, vars?: Record<string, string | number>): string {
  let s = DICT[lang]?.[key] ?? en[key] ?? key;
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.replace(`{${k}}`, String(v));
  return s;
}

export function isLang(x: unknown): x is Lang {
  return x === "en" || x === "es" || x === "hi";
}

