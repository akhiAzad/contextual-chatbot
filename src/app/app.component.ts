import {Component,AfterViewChecked,ElementRef,ViewChild} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import {ChatService,ChatMessage} from './services/chat.service';
import { RagService } from './services/rag.service';
import { marked } from 'marked';
import DOMPurify from 'dompurify';
import { OnInit } from '@angular/core';
import { AuthComponent } from './components/auth/auth.component';
import { SupabaseService } from './services/supabase.service';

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
  imports: [CommonModule, FormsModule, AuthComponent],
  templateUrl: './app.component.html',
  styleUrls: ['./app.component.css']
})

export class AppComponent implements AfterViewChecked, OnInit {

  conversations: Conversation[] = [];
  activeChatId: string | null = null;

  userInput = '';
  isLoading = false;
  errorMessage = '';
  sidebarOpen = false;
  isAuthenticated = false;
  isLoggingOut = false;

  // Hybrid memory
  private readonly RECENT_MESSAGES = 10;
  private readonly SUMMARY_BATCH_SIZE = 8;

  @ViewChild('messagesContainer')
  messagesContainer?: ElementRef<HTMLDivElement>;

  private lastScrollHeight = 0;

  ngAfterViewChecked(): void {

    const container =
      this.messagesContainer?.nativeElement;

    if (!container) {
      this.lastScrollHeight = 0;
      return;
    }

    if (
      container.scrollHeight !==
      this.lastScrollHeight
    ) {
      container.scrollTop = container.scrollHeight;

      this.lastScrollHeight = container.scrollHeight;
    }
  }

 constructor(
  private chatService: ChatService,
  private ragService: RagService,
  private supabaseService: SupabaseService
) {
  this.loadHistory();
}

  renderMarkdown(content: string): string {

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

    this.lastScrollHeight = 0;

    this.saveHistory();
  }


  openChat(chat: Conversation): void {

    if (this.isLoading) return;

    this.activeChatId = chat.id;
    this.errorMessage = '';
    this.sidebarOpen = false;

    this.lastScrollHeight = 0;

    this.saveHistory();
  }

  ngOnInit(): void {
  this.supabaseService.supabase.auth.getSession()
    .then(({ data, error }) => {

      if (error) {
        console.error('Session error:', error);
        return;
      }

      this.isAuthenticated = !!data.session;

    });

  this.supabaseService.supabase.auth.onAuthStateChange(
    (event, session) => {

      this.isAuthenticated = !!session;

      console.log('Auth event:', event);

    }
  );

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

  private async updateMemory(
    chat: Conversation
  ): Promise<void> {

    let count = chat.summarizedCount ?? 0;

    while (
      chat.messages.length - count >=
      this.RECENT_MESSAGES + this.SUMMARY_BATCH_SIZE
    ) {

      const end = Math.min(
        count + this.SUMMARY_BATCH_SIZE,
        chat.messages.length - this.RECENT_MESSAGES
      );

      // Select messages not already summarized
      const oldMessages = chat.messages.slice(
        count,
        end
      );

      if (oldMessages.length === 0) break;

      // Ask llama to update the summary
      const response = await firstValueFrom(
        this.chatService.summarizeMessages(
          chat.summary ?? '',
          oldMessages
        )
      );

      const updatedSummary =
        response.message.content.trim();

      if (!updatedSummary) {
        throw new Error(
          'llama3.2:latest returned an empty memory summary'
        );
      }

      chat.summary = updatedSummary;
      count = end;
      chat.summarizedCount = count;
      this.saveHistory();

      console.log(
        'Memory updated. Summarized messages:',
        count
      );
    }
  }

  private buildContext(chat: Conversation): ChatMessage[] {

    const count = chat.summarizedCount ?? 0;
    const unsummarizedMessages = chat.messages.slice(count);
    const recentMessages = unsummarizedMessages.slice(-(this.RECENT_MESSAGES +this.SUMMARY_BATCH_SIZE));

    const context: ChatMessage[] = [];

    if (chat.summary) {

      context.push({
        role: 'system',
        content: `
Summary of earlier conversation:

${chat.summary}

Use this summary when relevant.
Prefer recent messages if information conflicts.
`
      });
    }

    // Add short-term conversation memory
    context.push(...recentMessages);

    return context;
  }

  async sendMessage(): Promise<void> {

    const text = this.userInput.trim();

    if (!text || this.isLoading) return;

    // Create a conversation if none is active
    if (!this.activeChat) {

      const newConversation: Conversation = {
        id: crypto.randomUUID(),
        title: text.slice(0, 35),
        messages: [],
        summary: '',
        summarizedCount: 0
      };

      this.conversations.unshift(newConversation);

      this.activeChatId = newConversation.id;
    }

    const chat = this.activeChat!;

    //Save user question
    chat.messages.push({
      role: 'user',
      content: text,
      timestamp: new Date().toISOString()
    });

    this.userInput = '';
    this.errorMessage = '';
    this.isLoading = true;

    this.saveHistory();

    try {

      try {

        await this.updateMemory(chat);

      } 
      catch (memoryError) {

        console.warn('Memory summarization failed:',memoryError);
      }

      const conversationContext = this.buildContext(chat);
      const relevantChunks = await this.ragService.retrieve(text, 3);
      console.log('Retrieved RAG chunks:', relevantChunks);

      const retrievedContext = relevantChunks
        .map((chunk, index) =>
          `[Document Chunk ${index + 1}]\n${chunk.text}`
        )
        .join('\n\n');

      // REQUEST llama RESPONSE

      const response = await firstValueFrom(
        this.chatService.sendMessage(
          conversationContext,
          retrievedContext
        )
      );

      // SAVE AI RESPONSE
      chat.messages.push({
        role: 'assistant',
        content: response.message.content,
        timestamp: new Date().toISOString()
      });

      // SAVE COMPLETE HISTORY

      this.saveHistory();

    } catch (error) {

      console.error(
        'Chatbot error:',
        error
      );

      this.errorMessage =
        'Unable to generate a response. ' +
        'Please check Ollama and your knowledge base.';

    } finally {

      this.isLoading = false;
    }
  }

  // DELETE CONVERSATION
  deleteChat(id: string): void {

    if (this.isLoading) return;

    this.conversations =
      this.conversations.filter(
        chat => chat.id !== id
      );

    if (this.activeChatId === id) {
      this.activeChatId = null;
    }

    this.lastScrollHeight = 0;

    this.saveHistory();
  }

  async logout() {
  this.isLoggingOut = true;

  try {
    const { error } = await this.supabaseService.signOut();

    if (error) {
      throw error;
    }

    this.isAuthenticated = false;
    this.conversations = [];
    // this.messages = [];
    this.activeChatId = null;
    this.userInput = '';

  } catch (error: unknown) {
    console.error('Logout failed:', error);

  } finally {
    this.isLoggingOut = false;
  }
}

  private saveHistory(): void {

    try {

      localStorage.setItem(
        'llama-conversations',
        JSON.stringify(this.conversations)
      );

      if (this.activeChatId) {

        localStorage.setItem(
          'llama-active-chat',
          this.activeChatId
        );

      } else {

        localStorage.removeItem(
          'llama-active-chat'
        );
      }

    } catch (error) {

      console.error(
        'Could not save chat history:',
        error
      );
    }
  }

  private loadHistory(): void {

    try {

      const stored = localStorage.getItem(
        'llama-conversations'
      );

      this.conversations = stored
        ? JSON.parse(stored)
        : [];

      const savedId = localStorage.getItem(
        'llama-active-chat'
      );

      this.activeChatId =
        this.conversations.some(
          chat => chat.id === savedId
        )
          ? savedId
          : null;

    } catch (error) {

      console.error(
        'Could not load chat history:',
        error
      );

      this.conversations = [];
      this.activeChatId = null;
    }
  }
}
