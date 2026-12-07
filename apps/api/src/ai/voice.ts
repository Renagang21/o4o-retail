import { GoogleAuth } from 'google-auth-library';
import { AppError } from '../http/errors.js';
import type { FetchLike } from './gemini.js';

/*
 * Google 음성 인식(Speech-to-Text v2)·음성 응답(Text-to-Speech v1). 약국 O4O 와 같은 방식.
 * 인증은 실행 환경 서비스 계정(ADC). 키를 두지 않는다. 오디오·문장은 저장하지 않는다.
 * 설정이 없거나 관리자가 '브라우저 음성'을 고르면 화면이 브라우저 음성 기능을 쓴다.
 */

export interface VoiceClient {
  transcribe(audio: Buffer, mimeType: string): Promise<{ text: string; seconds: number }>;
  synthesize(text: string, voiceName?: string): Promise<{ audioBase64: string; mimeType: string }>;
}

export function createGoogleVoice(project: string, fetchImpl: FetchLike = fetch, getToken?: () => Promise<string>): VoiceClient {
  const auth = getToken ? null : new GoogleAuth({ scopes: ['https://www.googleapis.com/auth/cloud-platform'] });
  const token = async () => {
    if (getToken) return getToken();
    const t = await auth!.getAccessToken();
    if (!t) throw new AppError(503, 'AI_VOICE_NOT_CONFIGURED', 'Google 음성 서비스 인증이 설정되지 않았습니다.', '운영자가 AI 설정에서 브라우저 음성으로 바꾸거나 서비스 계정을 연결해야 합니다.');
    return t;
  };
  const call = async (url: string, body: unknown) => {
    let res: Response;
    try {
      res = await fetchImpl(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${await token()}` },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(30_000),
      });
    } catch (e) {
      if (e instanceof AppError) throw e;
      throw new AppError(502, 'AI_PROVIDER_ERROR', '음성 서비스에 연결하지 못했습니다.', '잠시 후 다시 시도하세요.');
    }
    if (!res.ok) throw new AppError(502, 'AI_PROVIDER_ERROR', `음성 서비스가 요청을 처리하지 못했습니다 (${res.status}).`, '잠시 후 다시 시도하세요.');
    return res.json() as Promise<Record<string, unknown>>;
  };
  return {
    async transcribe(audio) {
      const r = (await call(`https://speech.googleapis.com/v2/projects/${encodeURIComponent(project)}/locations/global/recognizers/_:recognize`, {
        config: { autoDecodingConfig: {}, languageCodes: ['ko-KR'], model: 'long' },
        content: audio.toString('base64'),
      })) as { results?: { alternatives?: { transcript?: string }[] }[]; metadata?: { totalBilledDuration?: string } };
      const text = (r.results ?? []).map((x) => x.alternatives?.[0]?.transcript ?? '').join(' ').trim();
      return { text, seconds: Number.parseFloat(r.metadata?.totalBilledDuration ?? '0') || 0 };
    },
    async synthesize(text, voiceName) {
      const r = (await call('https://texttospeech.googleapis.com/v1/text:synthesize', {
        input: { text },
        voice: { languageCode: 'ko-KR', ...(voiceName ? { name: voiceName } : {}) },
        audioConfig: { audioEncoding: 'MP3' },
      })) as { audioContent?: string };
      if (!r.audioContent) throw new AppError(502, 'AI_PROVIDER_ERROR', '음성을 만들지 못했습니다.');
      return { audioBase64: r.audioContent, mimeType: 'audio/mpeg' };
    },
  };
}
