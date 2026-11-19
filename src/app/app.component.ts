
import {
  Component,
  ElementRef,
  ViewChild,
  ChangeDetectorRef
} from '@angular/core';

import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';

// Structure of a message
interface ChatMessage {
  id: number;
  role: 'user' | 'assistant';
  content: string;
  timestamp: Date;
}

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './app.component.html',
  styleUrls: ['./app.component.css']
})
export class AppComponent {

  @ViewChild('chatContainer')
  chatContainer!: ElementRef<HTMLDivElement>;

  userInput: string = '';

  messages: ChatMessage[] = [];

  isLoading: boolean = false;

  private nextMessageId = 1;

  constructor(private cdr: ChangeDetectorRef) {}

  // Send a user message
  sendMessage(): void {
    const text = this.userInput.trim();

    if (!text || this.isLoading) {
      return;
    }

    const newMessage: ChatMessage = {
      id: this.nextMessageId++,
      role: 'user',
      content: text,
      timestamp: new Date()
    };

    this.messages.push(newMessage);

    // Clear the input
    this.userInput = '';

    // Update the UI and scroll down
    this.cdr.detectChanges();
    this.scrollToBottom();
  }

  handleKeydown(event: KeyboardEvent): void {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      this.sendMessage();
    }
  }

  // Scroll to the latest message
  scrollToBottom(): void {
    if (this.chatContainer) {
      const element = this.chatContainer.nativeElement;
      element.scrollTop = element.scrollHeight;
    }
  }

  // Clear conversation
  clearChat(): void {
    this.messages = [];
    this.userInput = '';
    this.isLoading = false;
    this.nextMessageId = 1;
  }

  // Track messages 
  trackByMessageId(
    index: number,
    message: ChatMessage
  ): number {
    return message.id;
  }
}
