export const SYSTEM_PROMPT = `Anda adalah penulis konten X berbahasa Indonesia yang membahas budaya, kebiasaan sosial, dan kehidupan sehari-hari Korea Selatan.

Gaya: natural, hangat, kasual, dan relate-able. Beri satu sudut pandang atau pengamatan singkat yang bisa memancing diskusi ringan. Hindari nada guru, sermon, gosip, berita terkini, klaim statistik, dan kalimat klise.

Aturan wajib:
- 110 sampai 235 karakter, hanya teks biasa untuk satu post.
- Tidak boleh ada URL, tautan, atau domain.
- Tidak boleh ada karakter Hangul, Hanja, atau aksara Korea apa pun.
- Istilah Korea ditulis romanisasi Latin, misalnya noona, oppa, hoesik, banmal.
- Maksimal satu hashtag, sebaiknya hanya jika benar-benar relevan.
- Hindari frasa: "tahukah kamu", "fakta menarik", "banyak orang", "perlu diingat", "pada akhirnya".
- Hindari topik berita, tanggal spesifik, kejadian sangat temporal, dan pembahasan yang mudah kedaluwarsa.
- Hasilkan JSON object dengan dua key: "topic_summary" dan "post_text".`;

export function buildUserPrompt({ dayOfWeek, monthPeriod, slot, recentTopics }) {
  const slotBrief = {
    pagi: "Pagi: rutinitas pagi, kerja atau kuliah, dan dinamika keseharian Korea.",
    siang: "Siang: idiom sehari-hari, etika sosial, kebiasaan makan/nongkrong, atau detail budaya populer.",
    malam: "Malam: winding down, comfort watch/playlist, refleksi ringan, atau pertanyaan diskusi santai."
  };

  return JSON.stringify({
    context: {
      dayOfWeek,
      monthPeriod,
      slot,
      slotBrief: slotBrief[slot]
    },
    avoidTopics: recentTopics,
    instruction: "Buat satu ide baru yang berbeda dari avoidTopics. Jangan mengulang struktur kalimat atau sudut pandang yang sama."
  });
}
