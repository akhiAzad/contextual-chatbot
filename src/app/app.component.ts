import { Component, AfterViewChecked, ElementRef, ViewChild } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import {ChatService,ChatMessage} from './services/chat.service';
import { firstValueFrom } from 'rxjs';
import { marked } from 'marked';
import DOMPurify from 'dompurify';
import { RagService } from './services/rag.service';

interface Conversation {
  id: string;
  title: string;
  messages: ChatMessage[];

  summary?: string;
  summarizedCount?: number;
}

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './app.component.html',
  styleUrls: ['./app.component.css']
})
export class AppComponent implements AfterViewChecked {
  conversations: Conversation[] = [];
  activeChatId: string | null = null;

  userInput = '';
  isLoading = false;
  errorMessage = '';
  sidebarOpen = false;


@ViewChild('messagesContainer')
messagesContainer?: ElementRef<HTMLDivElement>;

private lastScrollHeight = 0;

ngAfterViewChecked(): void {
  const container = this.messagesContainer?.nativeElement;

  if (!container) {
    this.lastScrollHeight = 0;
    return;
  }

  if (container.scrollHeight !== this.lastScrollHeight) {
    container.scrollTop = container.scrollHeight;
    this.lastScrollHeight = container.scrollHeight;
  }
}


 constructor(
  private chatService: ChatService,
  private ragService: RagService
) {
  this.loadHistory();
}


renderMarkdown(content: string): string {

  // Convert Markdown into HTML
  const html = marked.parse(content, {
    async: false,
    breaks: true,
    gfm: true
  });
  return DOMPurify.sanitize(html);
}

  get activeChat(): Conversation | undefined {
    return this.conversations.find(
      chat => chat.id === this.activeChatId
    );
  }

  get messages(): ChatMessage[] {
    return this.activeChat?.messages ?? [];
  }

  newChat(): void {
    if (this.isLoading) return;

    this.activeChatId = null;
    this.userInput = '';
    this.errorMessage = '';
    this.sidebarOpen = false;
  }

openChat(chat: Conversation): void {
  if (this.isLoading) return;

  this.activeChatId = chat.id;
  this.errorMessage = '';
  this.sidebarOpen = false;

  this.lastScrollHeight = 0;
  this.saveHistory();
}

  formatTime(timestamp?: string): string {
  if (!timestamp) return '';

  const date = new Date(timestamp);

  if (isNaN(date.getTime())) return '';

  return date.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true
  });
}

  sendMessage(): void {
    const text = this.userInput.trim();

    if (!text || this.isLoading) return;

    if (!this.activeChat) {
      const chat: Conversation = {
        id: crypto.randomUUID(),
        title: text.slice(0, 35),
        messages: []
      };

      this.conversations.unshift(chat);
      this.activeChatId = chat.id;
    }

    const chat = this.activeChat!;

  chat.messages.push({
  role: 'user',
  content: text,
  timestamp: new Date().toISOString()
});

    this.userInput = '';
    this.errorMessage = '';
    this.isLoading = true;

    this.saveHistory();

    this.chatService.sendMessage([...chat.messages])
      .subscribe({
      next: response => {
    chat.messages.push({
    role: 'assistant',
    content: response.message.content,
    timestamp: new Date().toISOString()
  });

  this.isLoading = false;
  this.saveHistory();
},

        error: error => {
          console.error('Ollama error:', error);

          this.errorMessage =
            'Unable to connect to Gemma. Check that Ollama is running.';

          this.isLoading = false;
        }
      });
  }

  deleteChat(id: string): void {
    if (this.isLoading) return;

    this.conversations = this.conversations.filter(
      chat => chat.id !== id
    );

    if (this.activeChatId === id) {
      this.activeChatId = null;
    }

    this.saveHistory();
  }

  private saveHistory(): void {
    try {
      localStorage.setItem(
        'gemma-conversations',
        JSON.stringify(this.conversations)
      );

      if (this.activeChatId) {
        localStorage.setItem(
          'gemma-active-chat',
          this.activeChatId
        );
      } else {
        localStorage.removeItem('gemma-active-chat');
      }
    } catch (error) {
      console.error('Could not save chat history:', error);
    }
  }

  private loadHistory(): void {
    try {
      const stored = localStorage.getItem(
        'gemma-conversations'
      );

      this.conversations = stored
        ? JSON.parse(stored)
        : [];

      const savedId = localStorage.getItem(
        'gemma-active-chat'
      );

      this.activeChatId = this.conversations.some(
        chat => chat.id === savedId
      ) ? savedId : null;

    } catch {
      this.conversations = [];
      this.activeChatId = null;
    }
  }
}
