import { seedDemoData } from '../src/services/mock/seedDemo.js';

const args = process.argv.slice(2);
const perfMode = args.includes('--200');
const classesCount = perfMode ? 4 : 3;
const studentsPerClass = perfMode ? 50 : 60;
const days = 30;

const t0 = performance.now();
const store = await seedDemoData({ classesCount, studentsPerClass, days });
const ms = Math.round(performance.now() - t0);

console.log(
  `Seeded demo data in ${ms}ms: ${store.classes.length} classes, ${store.students.length} students, ${store.attempts.length} attempts, ${store.tasks.length} tasks.`
);
