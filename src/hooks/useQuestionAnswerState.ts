"use client";

import { useCallback, useState } from "react";
import { buildAnswerPayload } from "@/components/assessment/QuestionRenderer";
import type { SanitizedQuestionDTO, SubmittedAnswerPayload } from "@/types/domain";

export function useQuestionAnswerState() {
  const [selectedOptionId, setSelectedOptionId] = useState("");
  const [textAnswer, setTextAnswer] = useState("");
  const [numericValue, setNumericValue] = useState("");
  const [unitValue, setUnitValue] = useState("");

  const resetAnswerInputs = useCallback(() => {
    setSelectedOptionId("");
    setTextAnswer("");
    setNumericValue("");
    setUnitValue("");
  }, []);

  const getPayloadForQuestion = useCallback(
    (question: SanitizedQuestionDTO | null | undefined): SubmittedAnswerPayload | null => {
      if (!question) return null;
      return buildAnswerPayload(question, {
        selectedOptionId,
        textAnswer,
        numericValue,
        unitValue,
      });
    },
    [selectedOptionId, textAnswer, numericValue, unitValue]
  );

  return {
    selectedOptionId,
    setSelectedOptionId,
    textAnswer,
    setTextAnswer,
    numericValue,
    setNumericValue,
    unitValue,
    setUnitValue,
    resetAnswerInputs,
    getPayloadForQuestion,
  };
}
