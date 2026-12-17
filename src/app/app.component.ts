
import {
  Component,
  AfterViewChecked,
  ElementRef,
  ViewChild,
  OnInit
} from '@angular/core';

import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { marked } from 'marked';
import DOMPurify from 'dompurify';

import { ChatService, ChatMessage } from './services/chat.service';
import { RagService } from './services/rag.service';
import { AuthComponent } from './components/auth/auth.component';
import { SupabaseService } from './services/supabase.service';
import { GoogleCalendarService } from './services/google-calendar.service';

interface Conversation {
  id: string;
  title: string;
  messages: ChatMessage[];
  summary: string;
  summarizedCount: number;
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

  private readonly RECENT_MESSAGES = 10;
  private readonly SUMMARY_BATCH_SIZE = 8;

  @ViewChild('messagesContainer')
  messagesContainer?: ElementRef<HTMLDivElement>;

  private lastScrollHeight = 0;

  constructor(
    private chatService: ChatService,
    private ragService: RagService,
    private supabaseService: SupabaseService,
    private googleCalendarService: GoogleCalendarService
  ) {}

  async ngOnInit(): Promise<void> {

    const { data } = await this.supabaseService.supabase.auth.getSession();

    this.isAuthenticated = !!data.session;

    if (data.session) {
      await this.loadConversations();
    }

    this.supabaseService.supabase.auth.onAuthStateChange(
      (event, session) => {

        this.isAuthenticated = !!session;

        if (event === 'SIGNED_IN' && session) {
          void this.loadConversations();
        }

        if (event === 'SIGNED_OUT') {
          this.conversations = [];
          this.activeChatId = null;
        }
      }
    );
  }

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

  // LOAD CONVERSATIONS FROM SUPABASE

  async loadConversations(): Promise<void> {

    const { data, error } =
      await this.supabaseService.getConversations();

    if (error) {
      console.error('Supabase error:', {
        message: error.message,
        details: error.details,
        hint: error.hint,
        code: error.code
      });

      return;
    }

    this.conversations = (data ?? []).map(row => ({
      id: row.id,
      title: row.title,
      summary: row.summary,
      summarizedCount: row.summarized_count,
      messages: []
    }));

    if (this.conversations.length > 0) {
      await this.openChat(this.conversations[0]);
    } else {
      this.activeChatId = null;
    }
  }

  // CREATE A NEW CHAT VIEW

  newChat(): void {

    if (this.isLoading) return;

    this.activeChatId = null;
    this.userInput = '';
    this.errorMessage = '';
    this.sidebarOpen = false;
    this.lastScrollHeight = 0;
  }

  // OPEN AN EXISTING CONVERSATION

  async openChat(chat: Conversation): Promise<void> {

    if (this.isLoading) return;

    this.activeChatId = chat.id;
    this.errorMessage = '';
    this.sidebarOpen = false;
    this.lastScrollHeight = 0;

    const { data, error } =
      await this.supabaseService.getMessages(chat.id);

    if (error) {
      console.error('Could not load messages:', error);
      return;
    }

    chat.messages = (data ?? []).map(row => ({
      role: row.role as 'user' | 'assistant',
      content: row.content,
      timestamp: row.created_at
    }));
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

  // UPDATE CONVERSATION MEMORY

  private async updateMemory(chat: Conversation): Promise<void> {

    let count = chat.summarizedCount ?? 0;

    while (
      chat.messages.length - count >=
      this.RECENT_MESSAGES + this.SUMMARY_BATCH_SIZE
    ) {

      const end = Math.min(
        count + this.SUMMARY_BATCH_SIZE,
        chat.messages.length - this.RECENT_MESSAGES
      );

      const oldMessages = chat.messages.slice(count, end);

      if (oldMessages.length === 0) break;

      const response = await firstValueFrom(
        this.chatService.summarizeMessages(
          chat.summary ?? '',
          oldMessages
        )
      );

      const updatedSummary = response.message.content.trim();

      if (!updatedSummary) {
        throw new Error('The model returned an empty summary.');
      }

      chat.summary = updatedSummary;
      count = end;
      chat.summarizedCount = count;

      await this.supabaseService.updateConversationSummary(
        chat.id,
        chat.summary,
        count
      );

      console.log('Memory updated. Summarized messages:', count);
    }
  }

  // BUILD CONTEXT FOR OLLAMA

 
private buildContext(chat: Conversation): ChatMessage[] {

  const count = chat.summarizedCount ?? 0;

  const unsummarizedMessages = chat.messages.slice(count);

  // Remove previous incorrect calculator responses
  const validMessages = unsummarizedMessages.filter(message => {

    if (message.role !== 'assistant') {
      return true;
    }

    const content = message.content.trim();

    if (
      content.includes('"name":"calculate"') ||
      content.includes('"parameters"') && content.includes('"expression"')
    ) {
      return false;
    }

    return true;
  });

  const recentMessages = validMessages.slice(
    -(this.RECENT_MESSAGES + this.SUMMARY_BATCH_SIZE)
  );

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

  context.push(...recentMessages);

  return context;
}

  // CONNECT GOOGLE CALENDAR

  async connectGoogleCalendar(): Promise<void> {

    try {
      await this.googleCalendarService.connectGoogleCalendar();

    } catch (error: any) {
      console.error('Google Calendar connection failed:', error);
      this.errorMessage = error.message || 'Could not connect Google Calendar.';
    }
  }

  // CHECK WHETHER THE USER IS ASKING ABOUT THEIR SCHEDULE

  private isCalendarQuestion(text: string): boolean {

    const keywords = [
      'schedule',
      'calendar',
      'appointment',
      'meeting',
      'events',
      'event',
      'task',
      'tasks',
      'to-do',
      'todo',
      'what do i have today',
      'what is on my calendar',
      'what am i doing today',
      'what are my plans today',
      'what should i do today'
    ];

    const question = text.toLowerCase();

    return keywords.some(keyword => question.includes(keyword));
  }

  // GET CALENDAR EVENTS AS CHATBOT CONTEXT

  private async getCalendarContext(text: string): Promise<string> {

    if (!this.isCalendarQuestion(text)) {
      return '';
    }

    const events = await this.googleCalendarService.getTodayEvents();

    if (!events || events.length === 0) {
      return 'The user has no events scheduled for today.';
    }

    return 'The user has these Google Calendar events scheduled for today:\n' +
      events.map((event: any) => {

        const start = event.start?.dateTime || event.start?.date || 'Unknown time';
        const end = event.end?.dateTime || event.end?.date || '';

        return `- ${event.summary || 'Untitled event'}: ${start} to ${end}`;

      }).join('\n');
  }

  // SEND MESSAGE

  async sendMessage(): Promise<void> {

    const text = this.userInput.trim();

    if (!text || this.isLoading) return;

    this.isLoading = true;
    this.errorMessage = '';
    this.userInput = '';

    try {

      let chat = this.activeChat;

      // CREATE CONVERSATION

      if (!chat) {

        const { data, error } =
          await this.supabaseService.createConversation(
            text.slice(0, 20)
          );

        if (error || !data) {
          throw error ?? new Error('Could not create conversation.');
        }

        chat = {
          id: data.id,
          title: data.title,
          messages: [],
          summary: data.summary,
          summarizedCount: data.summarized_count
        };

        this.conversations.unshift(chat);
        this.activeChatId = chat.id;
      }

      // ADD USER MESSAGE

      const userMessage: ChatMessage = {
        role: 'user',
        content: text,
        timestamp: new Date().toISOString()
      };

      chat.messages.push(userMessage);

      // SAVE USER MESSAGE IN DATABASE

      const { error: userMessageError } =
        await this.supabaseService.addMessage(
          chat.id,
          'user',
          text,
          chat.messages.length - 1
        );

      if (userMessageError) {
        throw userMessageError;
      }

      // UPDATE CONVERSATION MEMORY

      try {
        await this.updateMemory(chat);

      } catch (memoryError) {
        console.warn('Memory summarization failed:', memoryError);
      }

      // GET CONVERSATION CONTEXT

      const conversationContext = this.buildContext(chat);

      // GET DOCUMENT CONTEXT

      const relevantChunks = await this.ragService.retrieve(text, 3);

      const retrievedContext = relevantChunks
        .map((chunk, index) =>
          `[Document Chunk ${index + 1}]\n${chunk.text}`
        )
        .join('\n\n');

      // GET GOOGLE CALENDAR CONTEXT

      const calendarContext = await this.getCalendarContext(text);

      const finalContext = `
DOCUMENT CONTEXT:
${retrievedContext || 'No relevant documents found.'}

GOOGLE CALENDAR CONTEXT:
${calendarContext || 'No calendar information retrieved.'}
`;

      // GET RESPONSE FROM OLLAMA

      const response = await firstValueFrom(
        this.chatService.sendMessage(
          conversationContext,
          finalContext
        )
      );

      // ADD ASSISTANT RESPONSE

      const assistantMessage: ChatMessage = {
        role: 'assistant',
        content: response.message.content,
        timestamp: new Date().toISOString()
      };

      chat.messages.push(assistantMessage);

      // SAVE ASSISTANT MESSAGE IN DATABASE

      const { error: assistantMessageError } =
        await this.supabaseService.addMessage(
          chat.id,
          'assistant',
          assistantMessage.content,
          chat.messages.length - 1
        );

      if (assistantMessageError) {
        throw assistantMessageError;
      }

    } catch (error) {

      console.error('Chatbot error:', error);

      this.userInput = text;

      this.errorMessage =
        'Unable to generate a response. Please check the browser console for details.';

    } finally {
      this.isLoading = false;
    }
  }

  // DELETE CONVERSATION

  async deleteChat(id: string): Promise<void> {

    if (this.isLoading) return;

    const { error } =
      await this.supabaseService.deleteConversation(id);

    if (error) {
      console.error('Could not delete conversation:', error);
      return;
    }

    this.conversations = this.conversations.filter(
      chat => chat.id !== id
    );

    if (this.activeChatId === id) {
      this.activeChatId = null;
    }

    this.lastScrollHeight = 0;
  }

  // LOGOUT

  async logout(): Promise<void> {

    this.isLoggingOut = true;

    try {

      const { error } = await this.supabaseService.signOut();

      if (error) {
        throw error;
      }

      this.isAuthenticated = false;
      this.conversations = [];
      this.activeChatId = null;
      this.userInput = '';

    } catch (error) {
      console.error('Logout failed:', error);

    } finally {
      this.isLoggingOut = false;
    }
  }

}
