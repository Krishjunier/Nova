'use client';

import React, { useState } from 'react';
import { X, Smile, Equal, Send, Plus, Trash2 } from 'lucide-react';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { EmojiPicker } from './EmojiPicker';

interface CreatePollModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (pollData: {
    question: string;
    options: { id: string; text: string; votes: number; voters: string[] }[];
    is_multiple_choice: boolean;
  }) => void;
}

export const CreatePollModal: React.FC<CreatePollModalProps> = ({
  isOpen,
  onClose,
  onSubmit,
}) => {
  const [question, setQuestion] = useState('');
  const [options, setOptions] = useState<string[]>(['', '']);
  const [allowMultiple, setAllowMultiple] = useState(false);
  const [activeEmojiTarget, setActiveEmojiTarget] = useState<
    'question' | number | null
  >(null);

  const resetState = () => {
    setQuestion('');
    setOptions(['', '']);
    setAllowMultiple(false);
    setActiveEmojiTarget(null);
  };

  const handleClose = () => {
    resetState();
    onClose();
  };

  const handleOptionChange = (index: number, value: string) => {
    const updated = [...options];
    updated[index] = value;

    // Automatically append an empty option row if user filled the last one (up to 8 options)
    if (index === updated.length - 1 && value.trim() && updated.length < 8) {
      updated.push('');
    }
    setOptions(updated);
  };

  const handleRemoveOption = (index: number) => {
    if (options.length <= 2) return;
    setOptions(options.filter((_, i) => i !== index));
  };

  const handleAddEmoji = (emoji: string) => {
    if (activeEmojiTarget === 'question') {
      setQuestion((prev) => prev + emoji);
    } else if (typeof activeEmojiTarget === 'number') {
      const updated = [...options];
      updated[activeEmojiTarget] = (updated[activeEmojiTarget] || '') + emoji;
      setOptions(updated);
    }
    setActiveEmojiTarget(null);
  };

  const validOptions = options.map((o) => o.trim()).filter(Boolean);
  const canSubmit = question.trim().length > 0 && validOptions.length >= 2;

  const handleSubmit = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!canSubmit) return;

    onSubmit({
      question: question.trim(),
      options: validOptions.map((text, idx) => ({
        id: `opt_${idx + 1}`,
        text,
        votes: 0,
        voters: [],
      })),
      is_multiple_choice: allowMultiple,
    });

    handleClose();
  };

  return (
    <Dialog open={isOpen} onOpenChange={handleClose}>
      <DialogContent className="sm:max-w-md w-full bg-[#121b22] text-[#e9edef] border border-[#222e35] p-0 overflow-hidden rounded-2xl shadow-2xl">
        {/* Header matching image: ✕  Create poll */}
        <div className="flex items-center gap-4 px-5 py-4 border-b border-[#222e35]/60 bg-[#121b22]">
          <button
            type="button"
            onClick={handleClose}
            className="p-1 rounded-full text-[#8696a0] hover:text-[#e9edef] hover:bg-[#202c33] transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
          <h2 className="text-base font-semibold text-[#e9edef] tracking-wide">
            Create poll
          </h2>
        </div>

        {/* Scrollable Form Body */}
        <div className="p-6 space-y-6 max-h-[75vh] overflow-y-auto">
          {/* Question Section */}
          <div className="space-y-2">
            <label className="text-sm font-semibold text-[#e9edef] block">
              Question
            </label>
            <div className="relative flex items-center border-b-2 border-[#00a884] pb-1.5 focus-within:border-[#00a884] transition-colors">
              <input
                type="text"
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder="Ask question"
                className="w-full bg-transparent text-sm text-[#e9edef] placeholder-[#8696a0] focus:outline-none pr-8"
              />
              <button
                type="button"
                onClick={() =>
                  setActiveEmojiTarget(
                    activeEmojiTarget === 'question' ? null : 'question'
                  )
                }
                className="text-[#8696a0] hover:text-[#00a884] p-1 transition-colors shrink-0"
                title="Add emoji"
              >
                <Smile className="w-5 h-5" />
              </button>
            </div>
          </div>

          {/* Options Section */}
          <div className="space-y-3">
            <label className="text-sm font-semibold text-[#e9edef] block">
              Options
            </label>

            <div className="space-y-3">
              {options.map((opt, idx) => (
                <div
                  key={idx}
                  className="relative flex items-center border-b border-[#2a3942] pb-1.5 focus-within:border-[#00a884] transition-colors group"
                >
                  <input
                    type="text"
                    value={opt}
                    onChange={(e) => handleOptionChange(idx, e.target.value)}
                    placeholder="Add text"
                    className="w-full bg-transparent text-sm text-[#e9edef] placeholder-[#8696a0] focus:outline-none pr-16"
                  />

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        setActiveEmojiTarget(
                          activeEmojiTarget === idx ? null : idx
                        )
                      }
                      className="text-[#8696a0] hover:text-[#00a884] p-1 transition-colors"
                      title="Add emoji"
                    >
                      <Smile className="w-5 h-5" />
                    </button>

                    {options.length > 2 && idx < options.length - 1 ? (
                      <button
                        type="button"
                        onClick={() => handleRemoveOption(idx)}
                        className="text-[#8696a0] hover:text-red-400 p-1 transition-colors"
                        title="Remove option"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    ) : (
                      <div className="text-[#8696a0] p-1 cursor-grab">
                        <Equal className="w-5 h-5" />
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>

            {options.length < 8 && (
              <button
                type="button"
                onClick={() => setOptions([...options, ''])}
                className="text-xs text-[#00a884] font-medium flex items-center gap-1 hover:underline pt-1"
              >
                <Plus className="w-3.5 h-3.5" />
                Add option
              </button>
            )}
          </div>

          {/* Toggle Button matching image: Allow multiple answers [Toggle Switch] */}
          <div className="pt-2 pb-1 flex items-center justify-between">
            <span className="text-sm font-medium text-[#e9edef]">
              Allow multiple answers
            </span>

            {/* Exact toggle button style from screenshot */}
            <button
              type="button"
              role="switch"
              aria-checked={allowMultiple}
              onClick={() => setAllowMultiple(!allowMultiple)}
              className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors duration-200 ease-in-out focus:outline-none ${
                allowMultiple ? 'bg-[#00a884]' : 'bg-[#3b4a54]'
              }`}
            >
              <span
                className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-[#111b21] shadow-md ring-0 transition duration-200 ease-in-out ${
                  allowMultiple ? 'translate-x-5' : 'translate-x-0.5'
                }`}
              />
            </button>
          </div>

          {/* Emoji Popover if active */}
          {activeEmojiTarget !== null && (
            <div className="pt-2 animate-in fade-in">
              <EmojiPicker onSelect={handleAddEmoji} />
            </div>
          )}
        </div>

        {/* Footer with Floating Green Circular Send Button matching image */}
        <div className="p-4 bg-[#111b21] border-t border-[#222e35]/40 flex items-center justify-end">
          <button
            type="button"
            onClick={() => handleSubmit()}
            disabled={!canSubmit}
            className={`w-14 h-14 rounded-full flex items-center justify-center transition-all shadow-lg ${
              canSubmit
                ? 'bg-[#00a884] text-[#111b21] hover:scale-105 active:scale-95 shadow-[#00a884]/30'
                : 'bg-[#202c33] text-[#8696a0] cursor-not-allowed opacity-60'
            }`}
            title={canSubmit ? 'Send Poll' : 'Fill in question & at least 2 options'}
          >
            <Send className="w-6 h-6 fill-current -mr-0.5" />
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
};
