import type { PollResults, QuizAnswer, SealedPollContent } from '@/shared/e2eePolls';
import type { MessagePoll, SealedPoll } from './richTypes';

export const sealedPollView = (
  content: SealedPollContent, sealed: SealedPoll, results: PollResults | null, mine: number[] | null, answer: QuizAnswer | null,
): MessagePoll => {
  const graded = content.quiz && results && answer;
  return {
    question: content.question,
    options: content.options.map((text, index) => ({
      text, voter_count: results ? results.counts[index] ?? 0 : null, ...(graded ? { is_correct: index === answer.correct_option } : {}),
    })),
    multiple_answers: content.multiple_answers,
    anonymous: content.anonymous,
    quiz: content.quiz,
    explanation: graded ? answer.explanation ?? null : null,
    close_at: sealed.close_at,
    closed_at: sealed.closed_at,
    total_voters: results ? results.total : null,
    my_votes: mine ?? [],
    can_close: sealed.can_close,
    version: sealed.version,
  };
};
