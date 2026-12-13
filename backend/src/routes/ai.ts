import { Router, Response } from 'express';
import { z } from 'zod';
import { AuthenticatedRequest, requireTeacherAuth } from '../middleware/auth';
import { generateQuizWithGemini } from '../services/geminiQuiz';

const router = Router();

const generateSchema = z.object({
  topicOrNotes: z
    .string()
    .trim()
    .min(3, 'Please provide a lecture topic or paste lecture notes')
    .max(25000, 'Notes exceed the 25,000 character limit'),
  questionCount: z.number().int().min(1).max(50).default(10),
});

router.post('/generate', requireTeacherAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const parsed = generateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid generation request' });
      return;
    }

    const generated = await generateQuizWithGemini(
      parsed.data.topicOrNotes,
      parsed.data.questionCount
    );

    res.json({
      suggested_title: generated.suggested_title,
      model_used: generated.model_used,
      questions: generated.questions,
    });
  } catch (err) {
    console.error('Gemini quiz generation failed:', err);
    const message =
      err instanceof Error ? err.message : 'Failed to generate quiz questions with Gemini';
    res.status(502).json({
      error: `AI question generation failed: ${message}`,
    });
  }
});

export default router;
