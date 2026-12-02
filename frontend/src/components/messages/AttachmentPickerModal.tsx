'use client';

import React, { useState, useRef } from 'react';
import {
  Upload,
  Image as ImageIcon,
  Film,
  Mic,
  FileText,
  BarChart2,
  Calendar,
  MapPin,
  Sparkles,
  Smile,
  X,
  Loader2,
  CheckCircle2,
  AlertCircle,
  CheckSquare,
  Dot,
  Send,
} from 'lucide-react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { EmojiPicker } from './EmojiPicker';
import { api } from '@/lib/api';

interface AttachmentPickerModalProps {
  isOpen: boolean;
  onClose: () => void;
  conversationId?: string;
  onSendAttachment: (payload: {
    type: string;
    content?: string;
    attachments?: any[];
    metadata?: any;
  }) => void;
}

type TabType =
  | 'menu'
  | 'device_file'
  | 'poll'
  | 'emoji'
  | 'ai_image'
  | 'event'
  | 'location';

export const AttachmentPickerModal: React.FC<AttachmentPickerModalProps> = ({
  isOpen,
  onClose,
  conversationId,
  onSendAttachment,
}) => {
  const [activeTab, setActiveTab] = useState<TabType>('menu');

  // Device File Upload States
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [filePreview, setFilePreview] = useState<string | null>(null);
  const [fileTypeCategory, setFileTypeCategory] = useState<'image' | 'video' | 'audio' | 'document'>('image');
  const [isUploading, setIsUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [caption, setCaption] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Poll States (Single Choice vs Multiple Choice)
  const [pollQuestion, setPollQuestion] = useState('');
  const [pollOptions, setPollOptions] = useState(['Option 1', 'Option 2']);
  const [isMultipleChoice, setIsMultipleChoice] = useState(false);

  // AI Generation States
  const [aiPrompt, setAiPrompt] = useState('');
  const [isGeneratingAi, setIsGeneratingAi] = useState(false);
  const [generatedAiPreview, setGeneratedAiPreview] = useState<any>(null);

  // Event & Location states
  const [eventTitle, setEventTitle] = useState('');
  const [eventDate, setEventDate] = useState('Tomorrow, 6:00 PM');
  const [eventLocation, setEventLocation] = useState('New York & Live Stream');
  const [locName, setLocName] = useState('');
  const [locAddress, setLocAddress] = useState('');

  const resetState = () => {
    setActiveTab('menu');
    setSelectedFile(null);
    setFilePreview(null);
    setIsUploading(false);
    setUploadError(null);
    setCaption('');
    setPollQuestion('');
    setPollOptions(['Option 1', 'Option 2']);
    setIsMultipleChoice(false);
    setAiPrompt('');
    setGeneratedAiPreview(null);
    setEventTitle('');
    setLocName('');
    setLocAddress('');
  };

  const handleClose = () => {
    resetState();
    onClose();
  };

  // Open device file picker for specific category
  const openDevicePicker = (category: 'image' | 'video' | 'audio' | 'document') => {
    setFileTypeCategory(category);
    setActiveTab('device_file');
    setTimeout(() => {
      fileInputRef.current?.click();
    }, 100);
  };

  // Handle device file selection
  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setSelectedFile(file);
    setUploadError(null);

    // Auto-detect category from file MIME
    if (file.type.startsWith('image/')) {
      setFileTypeCategory('image');
      const reader = new FileReader();
      reader.onload = () => setFilePreview(reader.result as string);
      reader.readAsDataURL(file);
    } else if (file.type.startsWith('video/')) {
      setFileTypeCategory('video');
      const reader = new FileReader();
      reader.onload = () => setFilePreview(reader.result as string);
      reader.readAsDataURL(file);
    } else if (file.type.startsWith('audio/')) {
      setFileTypeCategory('audio');
      setFilePreview(URL.createObjectURL(file));
    } else {
      setFileTypeCategory('document');
      setFilePreview(null);
    }
  };

  // Upload file from device to backend & attach
  const handleUploadAndSend = async () => {
    if (!selectedFile) return;

    setIsUploading(true);
    setUploadError(null);

    try {
      const formData = new FormData();
      formData.append('file', selectedFile);
      if (conversationId) {
        formData.append('conversation_id', conversationId);
      }

      // Upload to /api/media/upload/
      const res = await api.post('/api/media/upload/', formData, {
        headers: {
          'Content-Type': 'multipart/form-data',
        },
      });

      const mediaData = res.data;
      const uploadedUrl = mediaData.url;
      const mediaType = mediaData.media_type || fileTypeCategory;

      onSendAttachment({
        type: mediaType,
        content: caption.trim() || undefined,
        attachments: [
          {
            type: mediaType,
            url: uploadedUrl,
            title: selectedFile.name,
            data: {
              file_size: `${(selectedFile.size / (1024 * 1024)).toFixed(1)} MB`,
              filename: selectedFile.name,
            },
          },
        ],
      });

      handleClose();
    } catch (err: any) {
      console.error('Upload error:', err);
      setUploadError(
        err.response?.data?.error ||
          err.response?.data?.detail ||
          'Failed to upload file from device. Please verify file format.'
      );
    } finally {
      setIsUploading(false);
    }
  };

  // Send Poll with Single Choice / Multiple Choice toggle
  const handleSendPoll = () => {
    if (!pollQuestion.trim()) return;
    const validOpts = pollOptions
      .filter((o) => o.trim())
      .map((o, idx) => ({
        id: `opt_${idx + 1}`,
        text: o.trim(),
        votes: 0,
        voters: [],
      }));

    if (validOpts.length < 2) return;

    onSendAttachment({
      type: 'poll',
      content: caption.trim() || undefined,
      metadata: {
        question: pollQuestion.trim(),
        options: validOpts,
        is_multiple_choice: isMultipleChoice,
        poll_type: isMultipleChoice ? 'multiple' : 'single',
        total_votes: 0,
      },
    });

    handleClose();
  };

  // AI Image generation with Gemini
  const handleGenerateAi = async () => {
    if (!aiPrompt.trim()) return;
    setIsGeneratingAi(true);
    try {
      const res = await api.post('/api/messaging/ai_image/', {
        prompt: aiPrompt.trim(),
      });
      setGeneratedAiPreview(res.data);
    } catch (err) {
      console.error('AI generation error:', err);
    } finally {
      setIsGeneratingAi(false);
    }
  };

  const handleConfirmSendAi = () => {
    if (!generatedAiPreview) return;
    onSendAttachment({
      type: 'ai_image',
      content: caption.trim() || `Generated with Gemini AI: "${aiPrompt}"`,
      attachments: [
        {
          type: 'ai_image',
          url: generatedAiPreview.image_url,
          title: aiPrompt,
          data: {
            prompt: aiPrompt,
            model: generatedAiPreview.model,
            style: generatedAiPreview.style,
          },
        },
      ],
    });
    handleClose();
  };

  const handleSendEmoji = (emoji: string) => {
    onSendAttachment({
      type: 'text',
      content: emoji,
    });
    handleClose();
  };

  const formatFileSize = (bytes: number) => {
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  };

  return (
    <Dialog open={isOpen} onOpenChange={handleClose}>
      <DialogContent className="sm:max-w-lg bg-card border-border/80 text-foreground p-0 overflow-hidden shadow-2xl">
        {/* Hidden Device File Input */}
        <input
          ref={fileInputRef}
          type="file"
          className="hidden"
          onChange={handleFileChange}
          accept={
            fileTypeCategory === 'image'
              ? 'image/*'
              : fileTypeCategory === 'video'
              ? 'video/*'
              : fileTypeCategory === 'audio'
              ? 'audio/*'
              : '.pdf,.doc,.docx,.txt,.csv,.xlsx,.zip'
          }
        />

        {/* Modal Header */}
        <div className={`p-4 border-b flex items-center justify-between transition-colors ${
          activeTab === 'poll' ? 'bg-[#121b22] border-[#2a3942]' : 'bg-card/80 border-border/60 backdrop-blur'
        }`}>
          <div className="flex items-center gap-2">
            {activeTab === 'poll' ? (
              <button
                type="button"
                onClick={() => setActiveTab('menu')}
                className="p-1 rounded-full text-[#8696a0] hover:text-[#e9edef] hover:bg-[#202c33] transition-colors mr-1"
                title="Back"
              >
                <X className="w-5 h-5" />
              </button>
            ) : activeTab !== 'menu' ? (
              <button
                type="button"
                onClick={() => {
                  setSelectedFile(null);
                  setFilePreview(null);
                  setActiveTab('menu');
                }}
                className="text-xs text-primary font-semibold hover:underline mr-1"
              >
                ← Back
              </button>
            ) : null}
            <DialogTitle className={`text-base font-bold ${activeTab === 'poll' ? 'text-[#e9edef]' : 'text-foreground'}`}>
              {activeTab === 'menu'
                ? 'Attach From Device & Multi-Media'
                : activeTab === 'device_file'
                ? `Attach ${fileTypeCategory.toUpperCase()} From Device`
                : activeTab === 'poll'
                ? 'Create poll'
                : activeTab === 'emoji'
                ? 'Select Emoji Reaction'
                : activeTab === 'ai_image'
                ? 'Gemini AI Concept Art'
                : 'Attachment'}
            </DialogTitle>
          </div>
          {activeTab !== 'poll' && (
            <button
              type="button"
              onClick={handleClose}
              className="p-1 rounded-full text-muted-foreground hover:bg-secondary"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Modal Body */}
        <div className="p-5 max-h-[75vh] overflow-y-auto">
          {/* MAIN MENU */}
          {activeTab === 'menu' && (
            <div className="space-y-4">
              <div className="p-3 rounded-xl bg-primary/10 border border-primary/20 text-xs text-foreground">
                <span className="font-bold text-primary block mb-0.5">
                  Device Direct Attachments
                </span>
                Browse and upload photos, videos, voice recordings, and files directly from your computer or phone.
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {[
                  {
                    category: 'image',
                    icon: ImageIcon,
                    label: 'Photo from Device',
                    sub: 'JPG, PNG, WebP',
                    color: 'text-blue-500 bg-blue-500/10 border-blue-500/20',
                    action: () => openDevicePicker('image'),
                  },
                  {
                    category: 'video',
                    icon: Film,
                    label: 'Video from Device',
                    sub: 'MP4, WebM, MOV',
                    color: 'text-purple-500 bg-purple-500/10 border-purple-500/20',
                    action: () => openDevicePicker('video'),
                  },
                  {
                    category: 'audio',
                    icon: Mic,
                    label: 'Audio from Device',
                    sub: 'MP3, WAV, M4A',
                    color: 'text-amber-500 bg-amber-500/10 border-amber-500/20',
                    action: () => openDevicePicker('audio'),
                  },
                  {
                    category: 'document',
                    icon: FileText,
                    label: 'Document from Device',
                    sub: 'PDF, DOC, TXT',
                    color: 'text-emerald-500 bg-emerald-500/10 border-emerald-500/20',
                    action: () => openDevicePicker('document'),
                  },
                  {
                    category: 'poll',
                    icon: BarChart2,
                    label: 'Live Poll',
                    sub: 'Single / Multi Choice',
                    color: 'text-indigo-500 bg-indigo-500/10 border-indigo-500/20',
                    action: () => setActiveTab('poll'),
                  },
                  {
                    category: 'ai_image',
                    icon: Sparkles,
                    label: 'Gemini AI Art',
                    sub: 'Text-to-Image Concept',
                    color: 'text-rose-500 bg-rose-500/10 border-rose-500/20',
                    action: () => setActiveTab('ai_image'),
                  },
                  {
                    category: 'emoji',
                    icon: Smile,
                    label: 'Emoji Categories',
                    sub: 'Diverse Emojis',
                    color: 'text-yellow-500 bg-yellow-500/10 border-yellow-500/20',
                    action: () => setActiveTab('emoji'),
                  },
                ].map((item, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={item.action}
                    className="flex flex-col items-center justify-center p-3.5 rounded-xl border border-border/80 hover:border-primary/60 hover:bg-secondary/40 transition-all text-center group"
                  >
                    <div
                      className={`w-11 h-11 rounded-full flex items-center justify-center mb-2 group-hover:scale-110 transition-transform ${item.color}`}
                    >
                      <item.icon className="w-5 h-5" />
                    </div>
                    <span className="text-xs font-bold text-foreground">
                      {item.label}
                    </span>
                    <span className="text-[10px] text-muted-foreground mt-0.5">
                      {item.sub}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* DEVICE FILE PREVIEW & UPLOAD SCREEN */}
          {activeTab === 'device_file' && (
            <div className="space-y-4">
              {!selectedFile ? (
                /* Drag & Drop / Click to Pick */
                <div
                  onClick={() => fileInputRef.current?.click()}
                  className="border-2 border-dashed border-border/80 hover:border-primary/60 rounded-2xl p-8 text-center cursor-pointer bg-secondary/20 hover:bg-secondary/40 transition-colors"
                >
                  <Upload className="w-10 h-10 text-primary mx-auto mb-3 animate-pulse" />
                  <p className="font-semibold text-sm text-foreground">
                    Click to browse your device
                  </p>
                  <p className="text-xs text-muted-foreground mt-1">
                    Select a {fileTypeCategory} file from your computer or phone
                  </p>
                </div>
              ) : (
                /* Selected File Preview */
                <div className="space-y-3">
                  <div className="p-3 rounded-xl bg-secondary/40 border border-border flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-lg bg-primary/10 text-primary flex items-center justify-center shrink-0">
                        {fileTypeCategory === 'image' && <ImageIcon className="w-5 h-5" />}
                        {fileTypeCategory === 'video' && <Film className="w-5 h-5" />}
                        {fileTypeCategory === 'audio' && <Mic className="w-5 h-5" />}
                        {fileTypeCategory === 'document' && <FileText className="w-5 h-5" />}
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-bold truncate text-foreground">
                          {selectedFile.name}
                        </p>
                        <p className="text-[10px] text-muted-foreground">
                          {formatFileSize(selectedFile.size)} • {selectedFile.type || fileTypeCategory}
                        </p>
                      </div>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setSelectedFile(null);
                        setFilePreview(null);
                      }}
                      className="text-xs text-muted-foreground hover:text-foreground"
                    >
                      Change
                    </Button>
                  </div>

                  {/* Visual Preview */}
                  {fileTypeCategory === 'image' && filePreview && (
                    <div className="rounded-xl overflow-hidden max-h-64 border border-border flex items-center justify-center bg-black/40">
                      <img
                        src={filePreview}
                        alt="Preview"
                        className="max-h-64 w-auto object-contain"
                      />
                    </div>
                  )}

                  {fileTypeCategory === 'video' && filePreview && (
                    <div className="rounded-xl overflow-hidden max-h-64 border border-border bg-black">
                      <video
                        src={filePreview}
                        controls
                        className="w-full max-h-64 object-contain"
                      />
                    </div>
                  )}

                  {fileTypeCategory === 'audio' && filePreview && (
                    <div className="p-4 rounded-xl border border-border bg-secondary/30">
                      <audio src={filePreview} controls className="w-full" />
                    </div>
                  )}

                  {/* Caption */}
                  <div>
                    <label className="text-xs font-medium text-muted-foreground">
                      Caption (Optional)
                    </label>
                    <Input
                      value={caption}
                      onChange={(e) => setCaption(e.target.value)}
                      placeholder="Add a message with this attachment..."
                      className="mt-1 text-xs"
                    />
                  </div>

                  {uploadError && (
                    <div className="p-3 rounded-lg bg-red-500/10 border border-red-500/20 text-xs text-red-500 flex items-center gap-2">
                      <AlertCircle className="w-4 h-4 shrink-0" />
                      <span>{uploadError}</span>
                    </div>
                  )}

                  {/* Send Button */}
                  <Button
                    onClick={handleUploadAndSend}
                    disabled={isUploading}
                    className="w-full gap-2"
                  >
                    {isUploading ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        Uploading From Device to MongoDB...
                      </>
                    ) : (
                      <>
                        <Upload className="w-4 h-4" />
                        Upload & Send Attachment
                      </>
                    )}
                  </Button>
                </div>
              )}
            </div>
          )}

          {/* INTERACTIVE POLL (MATCHING SCREENSHOT WITH TOGGLE SWITCH) */}
          {activeTab === 'poll' && (
            <div className="space-y-5 bg-[#121b22] text-[#e9edef] -m-5 p-5">
              {/* Question */}
              <div className="space-y-1.5">
                <label className="text-sm font-semibold text-[#e9edef] block">
                  Question
                </label>
                <div className="relative flex items-center border-b-2 border-[#00a884] pb-1.5">
                  <input
                    type="text"
                    value={pollQuestion}
                    onChange={(e) => setPollQuestion(e.target.value)}
                    placeholder="Ask question"
                    className="w-full bg-transparent text-sm text-[#e9edef] placeholder-[#8696a0] focus:outline-none pr-8"
                  />
                  <Smile className="w-5 h-5 text-[#8696a0] shrink-0" />
                </div>
              </div>

              {/* Options */}
              <div className="space-y-3">
                <label className="text-sm font-semibold text-[#e9edef] block">
                  Options
                </label>

                <div className="space-y-2.5">
                  {pollOptions.map((opt, i) => (
                    <div
                      key={i}
                      className="relative flex items-center border-b border-[#2a3942] pb-1.5 focus-within:border-[#00a884] transition-colors"
                    >
                      <input
                        type="text"
                        value={opt}
                        onChange={(e) => {
                          const copy = [...pollOptions];
                          copy[i] = e.target.value;
                          if (i === copy.length - 1 && e.target.value.trim() && copy.length < 8) {
                            copy.push('');
                          }
                          setPollOptions(copy);
                        }}
                        placeholder="Add text"
                        className="w-full bg-transparent text-sm text-[#e9edef] placeholder-[#8696a0] focus:outline-none pr-14"
                      />
                      <div className="flex items-center gap-2 shrink-0">
                        <Smile className="w-4 h-4 text-[#8696a0]" />
                        <span className="text-[#8696a0] text-lg font-bold select-none cursor-grab">
                          =
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Toggle Switch matching user screenshot: Allow multiple answers [Toggle Button] */}
              <div className="pt-2 flex items-center justify-between">
                <div>
                  <span className="text-sm font-medium text-[#e9edef] block">
                    Allow multiple answers
                  </span>
                  <span className="text-[11px] text-[#8696a0]">
                    {isMultipleChoice ? 'Multiple choice enabled' : 'Single choice only'}
                  </span>
                </div>

                <button
                  type="button"
                  role="switch"
                  aria-checked={isMultipleChoice}
                  onClick={() => setIsMultipleChoice(!isMultipleChoice)}
                  className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors duration-200 ease-in-out focus:outline-none ${
                    isMultipleChoice ? 'bg-[#00a884]' : 'bg-[#3b4a54]'
                  }`}
                >
                  <span
                    className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-[#111b21] shadow-md ring-0 transition duration-200 ease-in-out ${
                      isMultipleChoice ? 'translate-x-5' : 'translate-x-0.5'
                    }`}
                  />
                </button>
              </div>

              {/* Bottom Send Floating Green Button matching user screenshot */}
              <div className="pt-4 flex items-center justify-end">
                <button
                  type="button"
                  onClick={handleSendPoll}
                  disabled={!pollQuestion.trim() || pollOptions.filter((o) => o.trim()).length < 2}
                  className={`w-14 h-14 rounded-full flex items-center justify-center transition-all shadow-lg ${
                    pollQuestion.trim() && pollOptions.filter((o) => o.trim()).length >= 2
                      ? 'bg-[#00a884] text-[#111b21] hover:scale-105 active:scale-95 shadow-[#00a884]/30'
                      : 'bg-[#202c33] text-[#8696a0] cursor-not-allowed opacity-60'
                  }`}
                  title="Send Poll"
                >
                  <Send className="w-6 h-6 fill-current -mr-0.5" />
                </button>
              </div>
            </div>
          )}

          {/* DIVERSE MULTI-CATEGORY EMOJI PICKER */}
          {activeTab === 'emoji' && (
            <div className="flex justify-center">
              <EmojiPicker onSelect={handleSendEmoji} />
            </div>
          )}

          {/* GEMINI AI IMAGE GENERATOR */}
          {activeTab === 'ai_image' && (
            <div className="space-y-3">
              <div>
                <label className="text-xs font-bold text-primary flex items-center gap-1.5">
                  <Sparkles className="w-4 h-4" />
                  Gemini AI Concept Art Generator
                </label>
                <Textarea
                  value={aiPrompt}
                  onChange={(e) => setAiPrompt(e.target.value)}
                  placeholder="Describe the image: 'Futuristic quantum computer laboratory with glowing holograms, 8K hyperrealistic'..."
                  rows={3}
                  className="mt-1.5 text-xs"
                />
              </div>

              {!generatedAiPreview ? (
                <Button
                  onClick={handleGenerateAi}
                  disabled={!aiPrompt.trim() || isGeneratingAi}
                  className="w-full"
                >
                  {isGeneratingAi ? (
                    <>
                      <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                      Generating with Gemini AI...
                    </>
                  ) : (
                    'Generate AI Artwork'
                  )}
                </Button>
              ) : (
                <div className="space-y-3">
                  <div className="rounded-xl overflow-hidden border border-border">
                    <img
                      src={generatedAiPreview.image_url}
                      alt="AI Preview"
                      className="w-full h-44 object-cover"
                    />
                    <div className="p-2.5 bg-secondary/30 text-xs">
                      <p className="font-semibold text-foreground">
                        {generatedAiPreview.model}
                      </p>
                      <p className="text-[11px] text-muted-foreground italic">
                        &quot;{generatedAiPreview.prompt}&quot;
                      </p>
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <Button
                      variant="outline"
                      onClick={() => setGeneratedAiPreview(null)}
                      className="flex-1 text-xs"
                    >
                      Regenerate
                    </Button>
                    <Button
                      onClick={handleConfirmSendAi}
                      className="flex-1 text-xs gap-1.5"
                    >
                      Send AI Image
                    </Button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
};
