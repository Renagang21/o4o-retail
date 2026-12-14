// 업무 지식 Markdown(src/ai/guides/*.md) → src/ai/knowledge.generated.ts. 원본을 고친 뒤 실행한다.
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { readGuideDir, renderKnowledge } from '../ai/knowledge-md.js';

const dir = fileURLToPath(new URL('../ai/guides/', import.meta.url));
writeFileSync(fileURLToPath(new URL('../ai/knowledge.generated.ts', import.meta.url)), renderKnowledge(readGuideDir(dir)));
console.log('src/ai/knowledge.generated.ts 갱신');
