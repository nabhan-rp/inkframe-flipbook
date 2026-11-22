import type {
  BookCustomization,
  ComicBookData,
  ComicPageData,
  DbProviderProfile,
} from '../types/comic.ts';

export const DEFAULT_BOOK_CUSTOMIZATION: BookCustomization = {
  coverColor: '#1C2237',
  spineColor: '#131726',
  accentColor: '#D9482B',
  paperColor: '#FBF7EF',
  textColor: '#171717',
  fontTheme: 'editorial',
  backsoundPreset: 'batavia-noir',
  backsoundUrl: '',
  backsoundVolume: 0.25,
  clickSfx: 'paper-crisp',
  transitionStyle: 'curl-classic',
};

export interface SeedComicInput {
  slug: string;
  title: string;
  titleEn: string;
  synopsis: string;
  synopsisEn: string;
  genre: string;
  coverImageUrl: string;
  authorUid: string;
  authorName: string;
  status: ComicBookData['status'];
  allowUserStoryFork: boolean;
  initialState: Record<string, number>;
  customization?: BookCustomization;
  pages: ComicPageData[];
}

export const DEFAULT_SEED_COMICS: SeedComicInput[] = [
  {
    slug: 'misteri-menara-jam-batavia',
    title: 'Misteri Menara Jam Batavia',
    titleEn: 'The Batavia Clocktower Mystery',
    synopsis:
      'Tahun 1934. Lonceng menara jam kota berbunyi tiga belas kali pada tengah malam. Sebagai juru arsip detektif, telusuri gang batu basah, bongkar ruang mekanik tersembunyi, dan tulis sendiri akhir kasusnya.',
    synopsisEn:
      '1934. The harbor clocktower chimes thirteen times at midnight. As an archivist detective, investigate rain-slicked alleys, uncover the hidden clockwork vault, and author your own final chapter.',
    genre: 'Misteri Noir',
    coverImageUrl: '/src/assets/images/cover_batavia_chronicle_1795317506579.jpg',
    authorUid: 'studio-inkframe',
    authorName: 'Studio InkFrame',
    status: 'published',
    allowUserStoryFork: true,
    initialState: { petunjuk: 1, kepercayaan: 2 },
    customization: {
      coverColor: '#1B2436',
      spineColor: '#111622',
      accentColor: '#D9482B',
      paperColor: '#FBF7EF',
      textColor: '#171717',
      fontTheme: 'editorial',
      backsoundPreset: 'batavia-noir',
      backsoundVolume: 0.25,
      clickSfx: 'paper-crisp',
      transitionStyle: 'curl-classic',
    },
    pages: [
      {
        pageNumber: 1,
        chapterTitle: 'Bab 1 · Lonceng Ketiga Belas',
        layoutType: 'split-2',
        transitionStyle: 'curl-classic',
        isEnding: false,
        panels: [
          {
            id: 'b-p1-1',
            caption: 'Pukul 00:13 — Kabut pelabuhan menyelimuti Menara Jam Kota.',
            captionEn: '00:13 AM — Harbor mist wraps the Old Town Clocktower.',
            speaker: 'Inspektur Ardi',
            dialogue: 'Kronometer kuningan ini berhenti tepat saat dentang ketiga belas menggema.',
            dialogueEn: 'This brass chronometer froze the moment the thirteenth chime echoed.',
            imageUrl: '/src/assets/images/cover_batavia_chronicle_1795317506579.jpg',
            aspectRatio: '3:4',
            sceneTheme: 'clocktower',
          },
          {
            id: 'b-p1-2',
            caption: 'Jejak sepatu berlumpur mengarah ke gang sempit bernomor pintu 42.',
            captionEn: 'Muddy footprints lead down a cobblestone alley toward door number 42.',
            speaker: 'Catatan Lapangan',
            dialogue: 'Lampu gas masih hangat. Seseorang baru saja masuk beberapa menit lalu.',
            dialogueEn: 'The gas lamp is still warm. Someone slipped inside mere minutes ago.',
            imageUrl: '/src/assets/images/panel_clocktower_alley_1795317506634.jpg',
            aspectRatio: '4:3',
            sceneTheme: 'alley',
          },
        ],
        choices: [
          {
            id: 'c-1a',
            label: 'Ketuk Pintu 42 dengan halus',
            labelEn: 'Knock quietly on Door 42',
            targetPageNumber: 2,
            effectVar: 'kepercayaan',
            effectDelta: 1,
          },
          {
            id: 'c-1b',
            label: 'Periksa selokan roda gigi di samping gang',
            labelEn: 'Inspect the gear grate beside the alley',
            targetPageNumber: 3,
            effectVar: 'petunjuk',
            effectDelta: 2,
          },
        ],
      },
      {
        pageNumber: 2,
        chapterTitle: 'Bab 2 · Penjaga Arsip Bawah Tanah',
        layoutType: 'single',
        transitionStyle: 'curl-classic',
        isEnding: false,
        panels: [
          {
            id: 'b-p2-1',
            caption: 'Di balik pintu kayu ek, aroma kertas tua dan minyak mesin menyambutmu.',
            captionEn: 'Behind the oak door, the scent of archival paper and clock oil greets you.',
            speaker: 'Nadia (Juru Arsip)',
            dialogue: 'Kau datang tepat waktu, Ardi. Astrolab ini memetakan jalur terowongan di bawah menara.',
            dialogueEn: 'You arrived just in time, Ardi. This astrolabe maps the tunnels beneath the tower.',
            imageUrl: '/src/assets/images/panel_secret_archive_1795317507268.jpg',
            aspectRatio: '4:3',
            sceneTheme: 'archive',
          },
        ],
        choices: [
          {
            id: 'c-2a',
            label: 'Cocokkan kronometer dengan astrolab',
            labelEn: 'Align chronometer with the astrolabe',
            targetPageNumber: 4,
            effectVar: 'petunjuk',
            effectDelta: 2,
          },
          {
            id: 'c-2b',
            label: 'Tanyakan siapa pemesan kunci menara',
            labelEn: 'Ask who commissioned the tower key',
            targetPageNumber: 5,
            effectVar: 'kepercayaan',
            effectDelta: 1,
          },
        ],
      },
      {
        pageNumber: 3,
        chapterTitle: 'Bab 2 · Jejak Roda Gigi Kuningan',
        layoutType: 'split-2',
        transitionStyle: 'curl-classic',
        isEnding: false,
        panels: [
          {
            id: 'b-p3-1',
            caption: 'Di sela batu basah kau menemukan silinder tembaga berukir sandi.',
            captionEn: 'Between wet cobblestones you uncover an engraved brass cipher cylinder.',
            speaker: 'Inspektur Ardi',
            dialogue: 'Angka 42 dan koordinat jam matahari — ini mengarah langsung ke ruang arsip.',
            dialogueEn: 'Number 42 and sundial coordinates — straight toward the secret archive.',
            imageUrl: '/src/assets/images/panel_clocktower_alley_1795317506634.jpg',
            aspectRatio: '4:3',
            sceneTheme: 'alley',
          },
          {
            id: 'b-p3-2',
            caption: 'Tangga batu membawamu turun ke ruang arsip mekanik.',
            captionEn: 'Stone steps lead down into the clockwork archive.',
            speaker: 'Nadia (Juru Arsip)',
            dialogue: 'Jadi kau menemukan silinder cadangannya! Ayo periksa bersama.',
            dialogueEn: 'So you found the spare cylinder! Let us decode it together.',
            imageUrl: '/src/assets/images/panel_secret_archive_1795317507268.jpg',
            aspectRatio: '4:3',
            sceneTheme: 'archive',
          },
        ],
        choices: [
          {
            id: 'c-3a',
            label: 'Buka brankas di balik rak buku timur',
            labelEn: 'Open the vault behind the east bookshelf',
            targetPageNumber: 4,
            effectVar: 'petunjuk',
            effectDelta: 1,
          },
        ],
      },
      {
        pageNumber: 4,
        chapterTitle: 'Bab 3 · Ruang Waktu Tersembunyi',
        layoutType: 'single',
        transitionStyle: 'fade-cinematic',
        isEnding: true,
        endingLabel: 'Ending Peneliti · Rahasia Cetak Biru Terungkap',
        panels: [
          {
            id: 'b-p4-1',
            caption: 'Saat roda gigi menyatu, panel rahasia terbuka dan menyingkap naskah asli menara jam.',
            captionEn: 'As the gears interlock, a hidden panel reveals the original clocktower manuscript.',
            speaker: 'Narator',
            dialogue: 'Misteri dentang ketiga belas terpecahkan — namun satu halaman terakhir masih kosong menanti kisahmu.',
            dialogueEn: 'The thirteenth chime is solved — yet one final page remains blank for your own story.',
            imageUrl: '/src/assets/images/panel_secret_archive_1795317507268.jpg',
            aspectRatio: '4:3',
            sceneTheme: 'archive',
          },
        ],
        choices: [],
      },
      {
        pageNumber: 5,
        chapterTitle: 'Bab 3 · Aliansi Juru Arsip',
        layoutType: 'single',
        transitionStyle: 'fade-cinematic',
        isEnding: true,
        endingLabel: 'Ending Diplomat · Penjaga Rahasia Batavia',
        panels: [
          {
            id: 'b-p5-1',
            caption: 'Nadia menyerahkan kunci perak dan mengajakmu menjaga arsip kota dari sindikat kolektor.',
            captionEn: 'Nadia hands over the silver key, inviting you to guard the city archives.',
            speaker: 'Nadia (Juru Arsip)',
            dialogue: 'Kasus ini baru permulaan. Kau bisa menulis kelanjutan bab berikutnya kapan saja.',
            dialogueEn: 'This case is only the beginning. Write the next chapter whenever you are ready.',
            imageUrl: '/src/assets/images/cover_batavia_chronicle_1795317506579.jpg',
            aspectRatio: '3:4',
            sceneTheme: 'clocktower',
          },
        ],
        choices: [],
      },
    ],
  },
  {
    slug: 'kurir-cakrawala',
    title: 'Kurir Cakrawala',
    titleEn: 'Skyline Courier',
    synopsis:
      'Melintasi gugusan pulau awan dengan pesawat layang surya kuningan. Antar surat rahasia antar-dermaga langit dan tentukan rute berbahaya atau diplomatik.',
    synopsisEn:
      'Glide across floating cloud archipelagos in a brass solar skimmer. Deliver sealed dispatches across sky docks and chart your own aerial story.',
    genre: 'Petualangan Steampunk',
    coverImageUrl: '/src/assets/images/cover_stellar_courier_1795317506737.jpg',
    authorUid: 'studio-inkframe',
    authorName: 'Studio InkFrame',
    status: 'published',
    allowUserStoryFork: true,
    initialState: { bahan_bakar: 3, reputasi: 1 },
    customization: {
      coverColor: '#1E3A5F',
      spineColor: '#132742',
      accentColor: '#E08A1E',
      paperColor: '#FFFDF7',
      textColor: '#162032',
      fontTheme: 'modern-sans',
      backsoundPreset: 'sky-adventure',
      backsoundVolume: 0.25,
      clickSfx: 'wood-tap',
      transitionStyle: 'zoom-focus',
    },
    pages: [
      {
        pageNumber: 1,
        chapterTitle: 'Bab 1 · Dermaga Awan Timur',
        layoutType: 'split-2',
        transitionStyle: 'zoom-focus',
        isEnding: false,
        panels: [
          {
            id: 'k-p1-1',
            caption: 'Angin fajar bertiup kencang di atas cincin awan keemasan.',
            captionEn: 'Dawn gusts sweep across the golden cloud rings.',
            speaker: 'Kapten Kira',
            dialogue: 'Paket bersegel lilin merah ini harus sampai ke Menara Barat sebelum badai.',
            dialogueEn: 'This wax-sealed dispatch must reach the West Spire before the squall hits.',
            imageUrl: '/src/assets/images/cover_stellar_courier_1795317506737.jpg',
            aspectRatio: '3:4',
            sceneTheme: 'glider',
          },
          {
            id: 'k-p1-2',
            caption: 'Dua kapal udara bersandar di dermaga kayu terapung.',
            captionEn: 'Two timber airships sway at the floating sky dock.',
            speaker: 'Pengawas Dermaga',
            dialogue: 'Jalur atas penuh arus petir, tapi jalur lembah awan dijaga patroli cukai.',
            dialogueEn: 'The upper jetstream crackles with lightning, while the valley is patrolled.',
            imageUrl: '/src/assets/images/panel_orbital_dock_1795317507221.jpg',
            aspectRatio: '16:9',
            sceneTheme: 'sky-dock',
          },
        ],
        choices: [
          {
            id: 'k-1a',
            label: 'Terjang arus jet atas bersama glider surya',
            labelEn: 'Ride the upper jetstream in the solar glider',
            targetPageNumber: 2,
            effectVar: 'bahan_bakar',
            effectDelta: -1,
          },
          {
            id: 'k-1b',
            label: 'Bernegosiasi dengan nakhoda kapal dagang',
            labelEn: 'Negotiate passage aboard the merchant airship',
            targetPageNumber: 3,
            effectVar: 'reputasi',
            effectDelta: 2,
          },
        ],
      },
      {
        pageNumber: 2,
        chapterTitle: 'Bab 2 · Manuver Cakrawala',
        layoutType: 'single',
        transitionStyle: 'slide-snap',
        isEnding: true,
        endingLabel: 'Ending Pilot · Rekor Tercepat Menembus Awan',
        panels: [
          {
            id: 'k-p2-1',
            caption: 'Sayap kanvas memantulkan cahaya matahari terbit saat kau mendarat mulus di Menara Barat.',
            captionEn: 'Canvas wings catch the sunrise as you touch down cleanly on the West Spire.',
            speaker: 'Kapten Kira',
            dialogue: 'Pengiriman selesai lebih cepat dua jam! Ingin tambahkan petualangan rute baru?',
            dialogueEn: 'Delivered two hours ahead of schedule! Ready to chart a custom route?',
            imageUrl: '/src/assets/images/cover_stellar_courier_1795317506737.jpg',
            aspectRatio: '3:4',
            sceneTheme: 'glider',
          },
        ],
        choices: [],
      },
      {
        pageNumber: 3,
        chapterTitle: 'Bab 2 · Konvoi Dermaga Langit',
        layoutType: 'single',
        transitionStyle: 'slide-snap',
        isEnding: true,
        endingLabel: 'Ending Konvoi · Aliansi Nakhoda Langit',
        panels: [
          {
            id: 'k-p3-1',
            caption: 'Kapal Cloud Atlas mengawalmu menembus kabut dengan aman hingga tujuan.',
            captionEn: 'The airship Cloud Atlas escorts your glider safely through the mist.',
            speaker: 'Nakhoda Dermaga',
            dialogue: 'Setiap pelabuhan langit kini mengenal nama Kapten Kira.',
            dialogueEn: 'Every sky harbor now knows Captain Kira by name.',
            imageUrl: '/src/assets/images/panel_orbital_dock_1795317507221.jpg',
            aspectRatio: '16:9',
            sceneTheme: 'sky-dock',
          },
        ],
        choices: [],
      },
    ],
  },
  {
    slug: 'ekspedisi-logika-sains-sd',
    title: 'Ekspedisi Logika & Sains SD',
    titleEn: 'Elementary STEM & Logic Expedition',
    synopsis:
      'Buku interaktif APE untuk siswa SD dan guru saintek! Pecahkan operasi matematika dasar-lanjutan, jawab kuis cepat, dan program robot kurir memakai blok logika cerita.',
    synopsisEn:
      'Interactive educational flipbook for elementary STEM! Solve basic & advanced math puzzles, answer science quizzes, and guide a story robot with block coding.',
    genre: 'Edukasi & Saintek',
    coverImageUrl: '/src/assets/images/panel_orbital_dock_1795317507221.jpg',
    authorUid: 'studio-inkframe',
    authorName: 'Tim Guru Saintek InkFrame',
    status: 'published',
    allowUserStoryFork: true,
    initialState: { bintang_sains: 2, logika: 1 },
    customization: {
      coverColor: '#14532D',
      spineColor: '#052E16',
      accentColor: '#EA580C',
      paperColor: '#FAFBF5',
      textColor: '#18241C',
      fontTheme: 'playful-edu',
      backsoundPreset: 'playful-sd',
      backsoundVolume: 0.22,
      clickSfx: 'arcade-pop',
      transitionStyle: 'slide-snap',
    },
    pages: [
      {
        pageNumber: 1,
        chapterTitle: 'Misi 1 · Matematika Jembatan Surya',
        layoutType: 'split-2',
        transitionStyle: 'slide-snap',
        isEnding: false,
        panels: [
          {
            id: 'edu-p1-1',
            caption: 'Bima dan Robot Lumi harus mengisi daya panel jembatan sebelum sungai meluap.',
            captionEn: 'Bima and Lumi the Robot must charge the solar bridge before the river rises.',
            speaker: 'Guru Rina',
            dialogue: 'Setiap panel surya menghasilkan 12 Watt. Jika ada 4 panel aktif dan ditambah 8 Watt baterai cadangan, berapa total energinya?',
            dialogueEn: 'Each solar panel generates 12 Watts. With 4 panels plus an 8-Watt backup cell, what is the total energy?',
            imageUrl: '/src/assets/images/panel_orbital_dock_1795317507221.jpg',
            aspectRatio: '16:9',
            sceneTheme: 'sky-dock',
          },
          {
            id: 'edu-p1-2',
            caption: 'Bantu Lumi menghitung kapasitas energi agar gerbang jembatan terbuka.',
            captionEn: 'Help Lumi compute the exact power capacity to unlock the bridge.',
            speaker: 'Robot Lumi',
            dialogue: 'Klik tombol Latihan Interaktif di bawah halaman untuk memecahkan soal dan meraih +30 XP!',
            dialogueEn: 'Open the Interactive Block below to solve the equation and claim +30 XP!',
            imageUrl: '/src/assets/images/panel_secret_archive_1795317507268.jpg',
            aspectRatio: '4:3',
            sceneTheme: 'archive',
          },
        ],
        textBoxes: [
          {
            id: 'tb-edu-1',
            x: 6,
            y: 74,
            width: 88,
            htmlContent: '<strong>Catatan Guru:</strong> Urutan operasi hitung mendahulukan perkalian sebelum penjumlahan: <em>(a × b) + c</em>.',
            bgColor: '#FEF3C7',
            textColor: '#78350F',
            borderStyle: 'solid',
            align: 'left',
          },
        ],
        eduBlocks: [
          {
            id: 'edu-math-1',
            type: 'math',
            title: 'Operasi Hitung Daya Surya (Dasar)',
            difficulty: 'dasar',
            xpReward: 30,
            operationMode: 'arithmetic',
            formula: '(12 × 4) + 8 = ?',
            promptText: 'Hitung total Watt dari 4 panel surya @ 12 Watt ditambah baterai cadangan 8 Watt.',
            expectedAnswer: '56',
            unit: 'Watt',
            steps: [
              'Kalikan jumlah panel dan dayanya: 12 × 4 = 48 Watt.',
              'Tambahkan daya baterai cadangan: 48 + 8 = 56 Watt.',
            ],
          },
          {
            id: 'edu-math-adv-1',
            type: 'math',
            title: 'Persamaan Luas Trapesium Jembatan (Lanjutan)',
            difficulty: 'lanjutan',
            xpReward: 45,
            operationMode: 'geometry',
            formula: 'L = ½ × (a + b) × t = ½ × (6 + 10) × 4',
            promptText: 'Tentukan luas dek jembatan berbentuk trapesium dengan sisi sejajar 6 m, 10 m, dan tinggi 4 m.',
            expectedAnswer: '32',
            unit: 'm²',
            steps: [
              'Jumlahkan sisi sejajar: 6 + 10 = 16 m.',
              'Kalikan setengahnya dengan tinggi: ½ × 16 × 4 = 8 × 4 = 32 m².',
            ],
          },
        ],
        choices: [
          {
            id: 'edu-c-1',
            label: 'Lanjut ke Misi 2 · Kuis Saintek & Coding Robot SD',
            labelEn: 'Proceed to Mission 2 · Science Quiz & SD Robot Coding',
            targetPageNumber: 2,
            effectVar: 'bintang_sains',
            effectDelta: 2,
          },
        ],
      },
      {
        pageNumber: 2,
        chapterTitle: 'Misi 2 · Coding Robot SD & Kuis Energi',
        layoutType: 'single',
        transitionStyle: 'curl-classic',
        isEnding: true,
        endingLabel: 'Lulus Ekspedisi · Insinyur Muda Sains & Logika!',
        panels: [
          {
            id: 'edu-p2-1',
            caption: 'Di laboratorium akhir, Robot Lumi harus berjalan melewati rintangan menuju kapsul benih surya.',
            captionEn: 'In the final lab, Robot Lumi must navigate around obstacles to reach the solar seed capsule.',
            speaker: 'Robot Lumi',
            dialogue: 'Susun blok MAJU, BELOK_KANAN, atau ULANGI_2X di tantangan Coding SD dan jawab kuisnya!',
            dialogueEn: 'Stack MAJU, BELOK_KANAN, or ULANGI_2X blocks in the coding challenge and pass the quiz!',
            imageUrl: '/src/assets/images/cover_stellar_courier_1795317506737.jpg',
            aspectRatio: '3:4',
            sceneTheme: 'glider',
          },
        ],
        eduBlocks: [
          {
            id: 'edu-quiz-1',
            type: 'quiz',
            title: 'Kuis Perubahan Energi Sains',
            difficulty: 'dasar',
            xpReward: 25,
            quizMode: 'multiple_choice',
            question: 'Perubahan energi apakah yang terjadi pada panel surya saat menyalakan lampu jembatan?',
            options: [
              'Energi cahaya menjadi energi listrik lalu cahaya',
              'Energi gerak menjadi energi panas bumi',
              'Energi kimia menjadi energi bunyi murni',
            ],
            correctIndex: 0,
            explanation: 'Sel fotovoltaik menangkap energi cahaya matahari menjadi listrik untuk menyalakan lampu.',
          },
          {
            id: 'edu-coding-1',
            type: 'coding_sd',
            title: 'Coding Blok SD · Pandu Robot Lumi ke Kapsul!',
            difficulty: 'dasar',
            xpReward: 50,
            storyMission:
              'Robot Lumi menghadap ke Timur (kanan) dari kotak (0,0). Rintangan batu ada di (2,0) & (2,1). Antarkan Lumi ke Kapsul di (2,2)!',
            gridSize: 4,
            startPos: { x: 0, y: 0 },
            goalPos: { x: 2, y: 2 },
            obstacles: [
              { x: 2, y: 0 },
              { x: 2, y: 1 },
            ],
            availableBlocks: ['MAJU', 'BELOK_KANAN', 'BELOK_KIRI', 'ULANGI_2X', 'LOMPAT'],
            maxBlocks: 10,
            solutionHint: 'Coba: MAJU -> BELOK_KANAN -> ULANGI_2X -> MAJU -> BELOK_KIRI -> MAJU (atau gunakan LOMPAT melewati batu!).',
          },
        ],
        choices: [],
      },
    ],
  },
];

export interface SeedBlogPostInput {
  slug: string;
  title: string;
  category: string;
  coverImageUrl: string;
  excerpt: string;
  contentHtml: string;
  authorUid: string;
  authorName: string;
  authorRole: 'admin' | 'developer' | 'user';
}

export const DEFAULT_SEED_BLOG_POSTS: SeedBlogPostInput[] = [
  {
    slug: 'panduan-ape-saintek-dan-coding-sd-di-flipbook-3d',
    title: 'Merancang Buku APE Matematika, Saintek, & Coding SD di InkFrame 3D',
    category: 'Edukasi & APE',
    coverImageUrl: '/src/assets/images/panel_orbital_dock_1795317507221.jpg',
    excerpt:
      'Bagaimana guru SD dan pembuat konten edukasi menggabungkan komik interaktif 3D dengan soal matematika bertahap, kuis instan, serta puzzle pemrograman blok.',
    contentHtml:
      '<p>Kini <strong>InkFrame Flipbook</strong> tidak hanya hadir untuk cerita bergambar fiksi, melainkan juga sebagai <em>Alat Peraga Edukatif (APE)</em> digital yang memikat siswa.</p><h3>Fitur Utama untuk Guru & Kreator Edukasi</h3><ul><li><strong>Operasi Matematika Dasar &amp; Lanjutan:</strong> Siswa dapat mengecek langkah penyelesaian (step-by-step) dan meraih XP.</li><li><strong>Puzzle Coding Anak SD:</strong> Melatih logika algoritmik lewat blok perintah cerita (MAJU, BELOK, ULANGI_2X, LOMPAT).</li><li><strong>Backsound &amp; Efek Suara Klik:</strong> Menciptakan suasana belajar fokus tanpa kelelahan membaca.</li></ul><p>Cobalah membuka buku <em>Ekspedisi Logika &amp; Sains SD</em> di halaman Katalog untuk merasakan pengalaman belajar sambil berpetualang.</p>',
    authorUid: 'studio-inkframe',
    authorName: 'Tim Redaksi & Kurikulum InkFrame',
    authorRole: 'admin',
  },
  {
    slug: 'arsitektur-cdn-proxy-google-drive-edge-cache',
    title: 'Rilis Teknis: Proxy CDN Google Drive Auto-Public & Edge Cache Anti-Limit',
    category: 'Teknologi & Rilis',
    coverImageUrl: '/src/assets/images/panel_secret_archive_1795317507268.jpg',
    excerpt:
      'Setiap media gambar dan audio yang diunggah lewat Studio kini otomatis diset public reader dan disajikan melalui Edge Cache terpadu agar bebas kuota harian.',
    contentHtml:
      '<p>Salah satu kendala klasik memakai tautan Google Drive langsung pada aplikasi publik adalah error izin akses dan batas kuota unduhan harian.</p><h3>Solusi 3-Lapis pada InkFrame</h3><ol><li><strong>Otomatisasi Izin Public View:</strong> Saat aset diunggah melalui Developer Studio, API Drive v3 otomatis menambahkan izin <code>anyone/reader</code>.</li><li><strong>Cache Memori &amp; Disk Vault:</strong> Aset yang telah diambil melalui <code>/api/cdn/drive/:id</code> disimpan dengan <code>single-flight coalescing</code>.</li><li><strong>Header Edge CDN Lintas Hosting:</strong> Respons membawa <code>Cache-Control: public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800</code> sehingga kompatibel di Cloud Run, Cloudflare Workers, Vercel Edge, dan Netlify.</li></ol>',
    authorUid: 'studio-inkframe',
    authorName: 'Divisi Infrastruktur InkFrame',
    authorRole: 'admin',
  },
];

export interface SeedDbProviderInput {
  name: string;
  providerType: DbProviderProfile['providerType'];
  connectionMode: string;
  hostMasked: string;
  envVarRef: string;
  configMeta: Record<string, string | boolean | number>;
  activate?: boolean;
}

export const DEFAULT_SEED_PROVIDERS: SeedDbProviderInput[] = [
  {
    name: 'Cloud SQL PostgreSQL (Internal Runtime)',
    providerType: 'cloudsql_postgres',
    connectionMode: 'drizzle_pg_pool',
    hostMasked:
      typeof process !== 'undefined' && process.env?.SQL_HOST
        ? 'cloudsql-unix-proxy://***'
        : '127.0.0.1:5432',
    envVarRef: 'SQL_HOST / SQL_DB_NAME',
    configMeta: {
      orm: 'Drizzle ORM',
      region: 'asia-southeast1',
      sslMode: 'proxy-socket',
      poolMax: 10,
    },
    activate: true,
  },
  {
    name: 'External PostgreSQL (Supabase / Neon / RDS)',
    providerType: 'external_postgres',
    connectionMode: 'pg_tls_pool',
    hostMasked: 'postgres://***@db.example-provider.net:5432/inkframe',
    envVarRef: 'EXTERNAL_PG_HOST',
    configMeta: {
      orm: 'Drizzle / pg-pool',
      sslMode: 'require',
      poolMax: 20,
    },
  },
  {
    name: 'Cloudflare D1 (Serverless Edge SQLite)',
    providerType: 'cloudflare_d1',
    connectionMode: 'cloudflare_d1_binding',
    hostMasked: 'd1://binding/DB',
    envVarRef: 'wrangler.toml [[d1_databases]]',
    configMeta: {
      orm: 'Cloudflare D1 SQLite',
      edgeNative: true,
      zeroColdStart: true,
    },
  },
  {
    name: 'Local SQLite / Persistent Vault (Self-Host)',
    providerType: 'sqlite_local',
    connectionMode: 'local_file_vault',
    hostMasked: 'file://./data/inkframe-vault.json',
    envVarRef: 'DB_DRIVER=local',
    configMeta: {
      mode: 'Zero-Config Self-Host',
      persistentDisk: true,
    },
  },
  {
    name: 'Firebase Cloud Firestore (NoSQL Sync)',
    providerType: 'firebase_firestore',
    connectionMode: 'firebase_sdk',
    hostMasked: 'firestore://app-project',
    envVarRef: 'firebase-applet-config.json',
    configMeta: {
      mode: 'Document Store',
      realtimeListeners: true,
    },
  },
  {
    name: 'Prisma DB / Prisma Accelerate (Edge Pooling)',
    providerType: 'prisma_accelerate',
    connectionMode: 'prisma_edge_http',
    hostMasked: 'prisma://accelerate.prisma-data.net/?api_key=***',
    envVarRef: 'PRISMA_ACCELERATE_URL',
    configMeta: {
      targetRuntimes: 'Cloudflare Workers, Vercel Edge, Netlify',
      httpPooling: true,
    },
  },
];
