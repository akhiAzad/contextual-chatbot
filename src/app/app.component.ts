
import {
  Component,
  ElementRef,
  ViewChild
} from '@angular/core';

import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';

// message structure
interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
  time: Date;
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
  isLoading: boolean = false;

  messages: ChatMessage[] = [
    {
      role: 'assistant',
      content: 'Hello! How can I help you today?',
      time: new Date()
    }
  ];

  // Send a user message
  sendMessage(): void {
    const text = this.userInput.trim();

    if (!text || this.isLoading) return;

    this.messages.push({
      role: 'user',
      content: text,
      time: new Date()
    });

    this.userInput = '';
    this.isLoading = true;
    this.scrollToBottom();

    setTimeout(() => {
      const response = this.getMockResponse(text);

      this.messages.push({
        role: 'assistant',
        content: response,
        time: new Date()
      });

      this.isLoading = false;
      this.scrollToBottom();
    }, 1000);
  }

  getMockResponse(text: string): string {
    if (text.toLowerCase().includes('what did i ask before')) {
      const previousMessages = this.messages.filter(
        message => message.role === 'user'
      );

      const previous = previousMessages[
        previousMessages.length - 2
      ];

      return previous
        ? `Previously, you asked: "${previous.content}"`
        : 'You have not asked another question yet.';
    }

    return `You said: "${text}". This is a demo response.`;
  }

}
