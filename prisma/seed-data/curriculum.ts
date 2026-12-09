/**
 * Starter curriculum per course (3 modules × 4 lessons), milestones, projects and
 * rule-based badges. Content teams refine this in the LMS later; seeding is idempotent.
 */

type SkillCategory = "BLOCK_CODING" | "TEXT_CODING" | "ROBOTIC_ASSEMBLY" | "ELECTRONICS" | "PROBLEM_SOLVING";

export interface CurriculumSeed {
  courseCode: string;
  modules: { title: string; lessons: string[] }[];
  milestones: string[];
  projects: { title: string; brief: string; skillCategory: SkillCategory; maxScore?: number }[];
}

export const curriculum: CurriculumSeed[] = [
  {
    courseCode: "SCR-1",
    modules: [
      { title: "Mengenal Robot", lessons: ["Apa itu robot?", "Motor dan gerakan", "Sensor warna", "Robot penari"] },
      { title: "Logika Dasar", lessons: ["Urutan perintah", "Perulangan", "Jika-maka", "Variabel sederhana"] },
      { title: "Proyek Mini", lessons: ["Robot penyortir warna", "Game Scratch pertama", "Cerita interaktif", "Showcase orang tua"] },
    ],
    milestones: ["Memprogram robot bergerak maju-mundur", "Menggunakan perulangan dengan benar", "Menyelesaikan proyek penyortir warna"],
    projects: [
      { title: "Robot Penari", brief: "Program robot menari mengikuti irama.", skillCategory: "BLOCK_CODING" },
      { title: "Penyortir Warna", brief: "Robot memilah balok berdasarkan warna.", skillCategory: "ROBOTIC_ASSEMBLY" },
    ],
  },
  {
    courseCode: "PY-1",
    modules: [
      { title: "Dasar Python", lessons: ["Halo, Python!", "Variabel dan tipe data", "Input dan output", "Operasi matematika"] },
      { title: "Logika Program", lessons: ["Kondisi if-else", "Perulangan for", "Perulangan while", "List"] },
      { title: "Membuat Game", lessons: ["Fungsi", "Tebak angka", "Turtle graphics", "Proyek akhir"] },
    ],
    milestones: ["Menulis program dengan kondisi", "Membuat fungsi sendiri", "Menyelesaikan game tebak angka"],
    projects: [
      { title: "Kalkulator Sederhana", brief: "Kalkulator berbasis teks dengan menu.", skillCategory: "TEXT_CODING" },
      { title: "Game Tebak Angka", brief: "Game dengan petunjuk lebih besar/kecil dan skor.", skillCategory: "TEXT_CODING" },
    ],
  },
  {
    courseCode: "ARD-1",
    modules: [
      { title: "Listrik Dasar", lessons: ["Rangkaian dan breadboard", "LED dan resistor", "Hukum Ohm", "Tombol input"] },
      { title: "Sensor", lessons: ["Sensor cahaya", "Sensor suhu", "Sensor jarak ultrasonik", "Serial monitor"] },
      { title: "Aktuator & Proyek", lessons: ["Motor servo", "Buzzer dan nada", "Lampu lalu lintas", "Smart device mini"] },
    ],
    milestones: ["Merangkai LED dengan resistor yang tepat", "Membaca sensor via serial monitor", "Membuat lampu lalu lintas"],
    projects: [
      { title: "Lampu Lalu Lintas", brief: "Simulasi lampu lalu lintas dengan tombol penyeberang.", skillCategory: "ELECTRONICS" },
      { title: "Alarm Jarak", brief: "Buzzer berbunyi saat benda terlalu dekat.", skillCategory: "ELECTRONICS" },
    ],
  },
  {
    courseCode: "SPK-2",
    modules: [
      { title: "Rakit & Gerak", lessons: ["Merakit driving base", "Belok presisi", "Gyro sensor", "Tantangan labirin"] },
      { title: "Sensor Lanjut", lessons: ["Line follower 1 sensor", "Line follower PID", "Sensor jarak", "Lengan robot"] },
      { title: "Misi Kompetisi", lessons: ["Strategi misi", "Robot sumo", "Uji coba arena", "Simulasi lomba"] },
    ],
    milestones: ["Robot mengikuti garis tanpa keluar jalur", "Menyelesaikan labirin", "Menyelesaikan 3 misi arena"],
    projects: [
      { title: "Line Follower", brief: "Robot mengikuti garis hitam secepat mungkin.", skillCategory: "ROBOTIC_ASSEMBLY" },
      { title: "Robot Sumo", brief: "Robot mendorong lawan keluar arena.", skillCategory: "ROBOTIC_ASSEMBLY" },
    ],
  },
  {
    courseCode: "ROS-1",
    modules: [
      { title: "Linux & ROS 2", lessons: ["Terminal Linux", "Node dan topic", "Publisher & subscriber", "Launch file"] },
      { title: "Robot Bergerak", lessons: ["Teleoperasi", "Odometri", "LiDAR", "Simulasi Gazebo"] },
      { title: "Navigasi Otonom", lessons: ["SLAM", "Peta & lokalisasi", "Nav2 goal", "Proyek akhir"] },
    ],
    milestones: ["Membuat node publisher sendiri", "Membuat peta ruangan dengan SLAM", "Robot mencapai tujuan secara otonom"],
    projects: [
      { title: "Teleop Custom", brief: "Node kendali robot dari keyboard.", skillCategory: "TEXT_CODING" },
      { title: "Navigasi Otonom", brief: "Robot menuju titik tujuan sambil menghindari rintangan.", skillCategory: "PROBLEM_SOLVING" },
    ],
  },
];

export interface BadgeSeed {
  code: string;
  name: string;
  description: string;
  category: SkillCategory;
  tier: "BRONZE" | "SILVER" | "GOLD" | "PLATINUM";
  criteria: Record<string, unknown>;
}

export const badges: BadgeSeed[] = [
  { code: "FIRST_CLASS", name: "Langkah Pertama", description: "Hadir di kelas pertama.", category: "PROBLEM_SOLVING", tier: "BRONZE", criteria: { type: "sessions_attended", min: 1 } },
  { code: "ATTEND_10", name: "Rajin Hadir", description: "Hadir di 10 sesi.", category: "PROBLEM_SOLVING", tier: "SILVER", criteria: { type: "sessions_attended", min: 10 } },
  { code: "ATTEND_30", name: "Super Konsisten", description: "Hadir di 30 sesi.", category: "PROBLEM_SOLVING", tier: "GOLD", criteria: { type: "sessions_attended", min: 30 } },
  { code: "BLOCK_BRONZE", name: "Block Coder", description: "Menyelesaikan proyek block coding pertama.", category: "BLOCK_CODING", tier: "BRONZE", criteria: { type: "projects_completed", category: "BLOCK_CODING", min: 1 } },
  { code: "BLOCK_SILVER", name: "Block Master", description: "3 proyek block coding dengan nilai ≥ 70.", category: "BLOCK_CODING", tier: "SILVER", criteria: { type: "projects_completed", category: "BLOCK_CODING", min: 3, minScore: 70 } },
  { code: "TEXT_BRONZE", name: "Code Typist", description: "Menyelesaikan proyek text coding pertama.", category: "TEXT_CODING", tier: "BRONZE", criteria: { type: "projects_completed", category: "TEXT_CODING", min: 1 } },
  { code: "TEXT_SILVER", name: "Pythonista", description: "3 proyek text coding dengan nilai ≥ 70.", category: "TEXT_CODING", tier: "SILVER", criteria: { type: "projects_completed", category: "TEXT_CODING", min: 3, minScore: 70 } },
  { code: "ROBOT_BRONZE", name: "Robot Builder", description: "Menyelesaikan proyek perakitan robot pertama.", category: "ROBOTIC_ASSEMBLY", tier: "BRONZE", criteria: { type: "projects_completed", category: "ROBOTIC_ASSEMBLY", min: 1 } },
  { code: "ROBOT_SILVER", name: "Robot Engineer", description: "3 proyek perakitan robot dengan nilai ≥ 70.", category: "ROBOTIC_ASSEMBLY", tier: "SILVER", criteria: { type: "projects_completed", category: "ROBOTIC_ASSEMBLY", min: 3, minScore: 70 } },
  { code: "ELEC_BRONZE", name: "Circuit Starter", description: "Menyelesaikan proyek elektronika pertama.", category: "ELECTRONICS", tier: "BRONZE", criteria: { type: "projects_completed", category: "ELECTRONICS", min: 1 } },
  { code: "LESSONS_12", name: "Lulus Level", description: "Menyelesaikan 12 materi.", category: "PROBLEM_SOLVING", tier: "GOLD", criteria: { type: "lessons_completed", min: 12 } },
  { code: "MILESTONES_3", name: "Pencapai Target", description: "Mencapai 3 milestone.", category: "PROBLEM_SOLVING", tier: "GOLD", criteria: { type: "milestones_achieved", min: 3 } },
  { code: "MENTOR_STAR", name: "Bintang Kelas", description: "Diberikan instruktur untuk kerja sama dan kreativitas.", category: "PROBLEM_SOLVING", tier: "PLATINUM", criteria: {} },
];
