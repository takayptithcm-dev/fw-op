import React, { useState, useRef, useEffect } from 'react';
import { MessageCircle, X, Send, Loader2, Bot, User } from 'lucide-react';
import { sendChatMessage } from '../services/geminiService';
import ReactMarkdown from 'react-markdown';

interface ChatMessage {
  role: 'user' | 'model';
  text: string;
}

interface ChatbotProps {
  knowledgeBase: string;
}

export default function Chatbot({ knowledgeBase }: ChatbotProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([
    { role: 'model', text: 'Xin chào! Tôi là trợ lý chuyên gia về thi công Booth. Tôi có thể giúp gì cho bạn hôm nay?' }
  ]);
  const [input, setInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    if (isOpen) {
      scrollToBottom();
    }
  }, [messages, isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen]);

  const handleSend = async () => {
    if (!input.trim() || isLoading) return;

    const userMessage = input.trim();
    setInput('');
    
    // Add user message to UI immediately
    const newMessages: ChatMessage[] = [...messages, { role: 'user', text: userMessage }];
    setMessages(newMessages);
    setIsLoading(true);

    try {
      // Format history for Gemini API
      const history = messages.map(msg => ({
        role: msg.role,
        parts: [{ text: msg.text }]
      }));

      const responseText = await sendChatMessage(history, userMessage, knowledgeBase);
      
      if (responseText) {
        setMessages(prev => [...prev, { role: 'model', text: responseText }]);
      }
    } catch (error) {
      const msg =
        error instanceof Error && error.message
          ? error.message
          : 'Xin lỗi, đã có lỗi xảy ra khi kết nối. Vui lòng thử lại sau.';
      setMessages(prev => [...prev, { role: 'model', text: msg }]);
    } finally {
      setIsLoading(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  return (
    <>
      {/* Floating Button (sits cleanly above desktop 28px CAD status bar) */}
      <button
        type="button"
        onClick={() => setIsOpen(true)}
        className={`no-print fixed bottom-6 sm:bottom-14 right-6 btn btn-line !min-h-11 !px-4 shadow-float z-50 ${isOpen ? 'scale-90 opacity-0 pointer-events-none' : 'scale-100 opacity-100'}`}
        title="Hỏi chuyên gia thi công Booth"
        aria-label="Hỏi chuyên gia thi công Booth"
        aria-expanded={isOpen}
        tabIndex={isOpen ? -1 : 0}
      >
        <MessageCircle className="text-accent" />
        Hỏi AI
      </button>

      {/* Chat Window (mounted only when open so Tab never enters hidden controls) */}
      {isOpen && (
      <div
        role="dialog"
        aria-label="Chuyên gia thi công Booth"
        className="no-print fixed bottom-6 sm:bottom-14 right-6 w-[calc(100vw-32px)] max-w-sm sm:w-96 bg-surface rounded-xl shadow-modal border border-line flex flex-col overflow-hidden origin-bottom-right z-50"
        style={{ height: '500px', maxHeight: 'calc(100vh - 48px)' }}
      >
        {/* Header */}
        <div className="bg-surface-subtle border-b border-line px-4 py-3 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 bg-accent text-accent-ink rounded-lg flex items-center justify-center shrink-0">
              <Bot className="w-4 h-4" />
            </div>
            <div>
              <h3 className="font-bold text-sm text-ink leading-tight">Chuyên gia thi công Booth</h3>
              <p className="text-xs text-ink-muted">Tư vấn vật liệu &amp; quy cách xưởng</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setIsOpen(false)}
            className="text-ink-muted hover:text-ink hover:bg-surface-hover p-2 rounded-lg transition-tactile"
            aria-label="Đóng hộp thoại"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Messages Area */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3.5 bg-canvas">
          {messages.map((msg, idx) => (
            <div
              key={idx}
              className={`flex gap-2.5 max-w-[88%] ${msg.role === 'user' ? 'ml-auto flex-row-reverse' : ''}`}
            >
              <div className={`w-7 h-7 shrink-0 rounded-lg flex items-center justify-center ${msg.role === 'user' ? 'bg-surface-subtle border border-line text-ink-secondary' : 'bg-accent-soft border border-accent-border text-accent'}`}>
                {msg.role === 'user' ? <User className="w-3.5 h-3.5" /> : <Bot className="w-3.5 h-3.5" />}
              </div>
              <div
                className={`px-3.5 py-2.5 rounded-xl text-[13px] leading-relaxed ${
                  msg.role === 'user'
                    ? 'bg-accent text-accent-ink rounded-tr-xs'
                    : 'bg-surface border border-line text-ink rounded-tl-xs'
                }`}
              >
                {msg.role === 'user' ? (
                  <p className="whitespace-pre-wrap">{msg.text}</p>
                ) : (
                  <div className="markdown-body prose prose-sm max-w-none [&_p]:my-1 [&_ul]:my-1 [&_li]:my-0.5 text-ink">
                    <ReactMarkdown>{msg.text}</ReactMarkdown>
                  </div>
                )}
              </div>
            </div>
          ))}
          {isLoading && (
            <div className="flex gap-2.5 max-w-[85%]">
              <div className="w-7 h-7 shrink-0 rounded-lg bg-accent-soft border border-accent-border text-accent flex items-center justify-center">
                <Bot className="w-3.5 h-3.5" />
              </div>
              <div className="px-3.5 py-2.5 bg-surface border border-line rounded-xl rounded-tl-xs flex items-center gap-2">
                <Loader2 className="w-3.5 h-3.5 text-accent animate-spin" />
                <span className="text-xs text-ink-muted font-medium">Đang phân tích...</span>
              </div>
            </div>
          )}
          <div ref={messagesEndRef} />
        </div>

        {/* Input Area */}
        <div className="p-3 bg-surface border-t border-line shrink-0">
          <div className="flex items-end gap-1.5 bg-canvas border border-line-strong rounded-lg p-1 focus-within:border-accent transition-tactile">
            <textarea
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="Hỏi về vật liệu, quy cách..."
              aria-label="Nội dung câu hỏi cho chuyên gia thi công"
              className="flex-1 max-h-32 min-h-[36px] bg-transparent border-none focus:ring-0 resize-none py-1.5 px-2.5 text-xs text-ink placeholder:text-ink-muted outline-none"
              rows={1}
            />
            <button
              type="button"
              onClick={handleSend}
              disabled={!input.trim() || isLoading}
              className="p-2 bg-accent hover:bg-accent-hover text-accent-ink rounded-md disabled:opacity-40 disabled:cursor-not-allowed transition-tactile shrink-0"
              aria-label="Gửi tin nhắn"
            >
              <Send className="w-3.5 h-3.5" />
            </button>
          </div>
          <p className="text-xs text-center text-ink-muted mt-2">
            Vui lòng đối chiếu lại thông số kỹ thuật trước khi ra lệnh xưởng.
          </p>
        </div>
      </div>
      )}
    </>
  );
}
