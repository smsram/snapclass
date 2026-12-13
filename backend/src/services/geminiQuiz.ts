import { GoogleGenAI, Schema, Type } from '@google/genai';
import { z } from 'zod';
import { env } from '../config/env';
import { GeneratedQuestionDraft } from '../types';

const PRIMARY_MODEL = 'gemini-3.8-flash';
const FALLBACK_MODEL = 'gemini-3.5-flash-lite';

const quizResponseSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    suggested_title: {
      type: Type.STRING,
      description: 'A crisp, descriptive title for this classroom quiz.',
    },
    questions: {
      type: Type.ARRAY,
      description: 'Multiple-choice questions suitable for a live university or classroom quiz.',
      items: {
        type: Type.OBJECT,
        properties: {
          question_text: {
            type: Type.STRING,
            description: 'Clear, concise question stem readable on a classroom projector.',
          },
          options: {
            type: Type.ARRAY,
            description: 'Exactly 4 distinct, plausible answer options.',
            items: { type: Type.STRING },
            minItems: '4',
            maxItems: '4',
          },
          correct_option_index: {
            type: Type.INTEGER,
            description: 'Zero-based index (0, 1, 2, or 3) of the correct option.',
            minimum: 0,
            maximum: 3,
          },
          explanation: {
            type: Type.STRING,
            description: 'Brief 1-2 sentence explanation of the correct answer for post-question review.',
          },
        },
        required: ['question_text', 'options', 'correct_option_index', 'explanation'],
      },
    },
  },
  required: ['suggested_title', 'questions'],
};

const generatedQuizZod = z.object({
  suggested_title: z.string().trim().min(1).max(255),
  questions: z
    .array(
      z.object({
        question_text: z.string().trim().min(1),
        options: z.array(z.string().trim().min(1)).length(4),
        correct_option_index: z.number().int().min(0).max(3),
        explanation: z.string().trim().min(1),
      })
    )
    .min(1),
});

export interface GeneratedQuizResult {
  suggested_title: string;
  questions: GeneratedQuestionDraft[];
  model_used: string;
}

async function callGeminiModel(
  ai: GoogleGenAI,
  model: string,
  topicOrNotes: string,
  questionCount: number
): Promise<GeneratedQuizResult> {
  const prompt = [
    `You are an experienced university lecturer creating a live classroom quiz.`,
    `Generate exactly ${questionCount} clean, well-balanced multiple-choice questions based on the following topic or lecture notes.`,
    `Guidelines:`,
    `- Each question must be concise enough to read quickly on a classroom projector.`,
    `- Provide exactly 4 distinct options per question with only one unambiguously correct answer.`,
    `- Vary the position of correct_option_index across 0, 1, 2, and 3 naturally.`,
    `- Avoid trick wording, "all of the above", or "none of the above" unless strictly essential.`,
    `- Keep each explanation brief (1-2 crisp sentences).`,
    ``,
    `Lecture Topic / Notes:`,
    `"""`,
    topicOrNotes,
    `"""`,
  ].join('\n');

  const response = await ai.models.generateContent({
    model,
    contents: prompt,
    config: {
      temperature: 0.4,
      responseMimeType: 'application/json',
      responseSchema: quizResponseSchema,
    },
  });

  const text = response.text?.trim();
  if (!text) {
    throw new Error(`Empty response from Gemini model ${model}`);
  }

  const parsedJson = JSON.parse(text);
  const validated = generatedQuizZod.parse(parsedJson);

  return {
    suggested_title: validated.suggested_title,
    questions: validated.questions.map((q) => ({
      question_text: q.question_text,
      options: [q.options[0], q.options[1], q.options[2], q.options[3]],
      correct_option_index: q.correct_option_index,
      explanation: q.explanation,
    })),
    model_used: model,
  };
}

export async function generateQuizWithGemini(
  topicOrNotes: string,
  questionCount = 10
): Promise<GeneratedQuizResult> {
  const apiKey = process.env.GEMINI_API_KEY?.trim() || env.geminiApiKey;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured on the server');
  }

  const ai = new GoogleGenAI({ apiKey });

  try {
    return await callGeminiModel(ai, PRIMARY_MODEL, topicOrNotes, questionCount);
  } catch (primaryErr) {
    console.warn(
      `Primary model ${PRIMARY_MODEL} failed, falling back to ${FALLBACK_MODEL}:`,
      primaryErr instanceof Error ? primaryErr.message : primaryErr
    );
    return await callGeminiModel(ai, FALLBACK_MODEL, topicOrNotes, questionCount);
  }
}
