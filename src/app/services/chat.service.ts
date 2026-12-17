
import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, of, switchMap } from 'rxjs';
import { ToolService } from './tool.service';

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string;
  timestamp?: string;
  tool_name?: string;

  tool_calls?: {
    function: {
      name: string;
      arguments: {
        expression?: string;
      };
    };
  }[];
}

export interface OllamaResponse {
  message: ChatMessage;
  done: boolean;
}

@Injectable({
  providedIn: 'root'
})
export class ChatService {

  private apiUrl = '/ollama/api/chat';

  constructor(
    private http: HttpClient,
    private toolService: ToolService
  ) {}

  // Generate a chatbot response and handle calculator tool calls

  sendMessage(
    messages: ChatMessage[],
    retrievedContext: string = ''
  ): Observable<OllamaResponse> {

    const systemMessage: ChatMessage = {
      role: 'system',
      content: `
You are llama3.2:latest, a helpful AI assistant.

You may receive three types of additional information:

1. DOCUMENT CONTEXT:
This comes from the user's RAG knowledge base.
Use it when answering questions about documents.

2. GOOGLE CALENDAR CONTEXT:
This contains the user's actual calendar events.
Use it when answering questions about schedules,
meetings, appointments, and daily tasks.

3. CALCULATOR TOOL:

Use the calculator tool ONLY when the user explicitly
asks for a mathematical calculation.

Examples that REQUIRE the calculator:
- What is 250 multiplied by 35?
- Calculate 15% of 800.
- What is 500 minus 175?
- What is the square root of 144?

Examples that MUST NOT use the calculator:
- What is the capital of Bangladesh?
- What is photosynthesis?
- Explain artificial intelligence.
- Who is Albert Einstein?

For questions that do not require mathematical
calculations, answer normally without calling any tool.

Never use the calculator to answer factual questions.
Never pass words, names, or places to the calculator.


IMPORTANT RULES:
- Use the relevant context to answer the user's question.
- Do not confuse document information with calendar information.
- If calendar events are provided, use them to answer schedule questions.
- If document information is missing, say you could not find it in the documents.
- Never invent events or document facts.
- Explain calculator results clearly.

RETRIEVED INFORMATION:
${retrievedContext || 'No additional information available.'}
`
    };

    const lastUserMessage = [...messages]
  .reverse()
  .find(message => message.role === 'user')?.content ?? '';

const needsCalculator =
  /\d\s*[+\-*/%^]\s*\d/.test(lastUserMessage) ||
  (
    /\d/.test(lastUserMessage) &&
    /\b(calculate|compute|multiply|multiplied|times|divide|divided|plus|minus|subtract|addition|percentage|percent|square root|power)\b/i.test(lastUserMessage)
  );

    // Tell Ollama what the calculator tool does

    const calculatorTool = {
      type: 'function',
      function: {
        name: 'calculate',
        description: 'Calculate a mathematical expression.',
        parameters: {
          type: 'object',
          properties: {
            expression: {
              type: 'string',
              description: 'Mathematical expression, such as 250*35 or 15/100*800'
            }
          },
          required: ['expression']
        }
      }
    };

    // First request: Send the question and calculator tool to Ollama

    return this.http.post<OllamaResponse>(
      this.apiUrl,
      {
        model: 'llama3.2:latest',
        messages: [
          systemMessage,
          ...messages
        ],
       tools: needsCalculator ? [calculatorTool] : [],
        stream: false
      }
    ).pipe(

      switchMap(response => {

        // Check whether Ollama requested a tool

        const toolCalls = response.message.tool_calls;

        // If no tool is requested, return the normal response

        if (!toolCalls || toolCalls.length === 0) {
          return of(response);
        }

        // Execute the requested tools

        const toolResults: ChatMessage[] = toolCalls.map(toolCall => {

          let result: string;

          try {

            if (toolCall.function.name !== 'calculate') {
              throw new Error('Unknown tool');
            }

            const expression = toolCall.function.arguments.expression;

            if (!expression) {
              throw new Error('Missing mathematical expression');
            }

            if (!/^[0-9+\-*/().%^%\s]+$/.test(expression)) {
              throw new Error('Calculator only accepts mathematical expressions');
            }

            const answer = this.toolService.calculate(expression);

            result = String(answer);

          } catch (error) {

            result = error instanceof Error
              ? `Calculation error: ${error.message}`
              : 'Calculation failed';

          }

          return {
            role: 'tool',
            tool_name: toolCall.function.name,
            content: result
          };

        });

        // Second request: Send the calculator result back to Ollama

        return this.http.post<OllamaResponse>(
          this.apiUrl,
          {
            model: 'llama3.2:latest',
            messages: [
              systemMessage,
              ...messages,
              response.message,
              ...toolResults
            ],
            stream: false
          }
        );

      })

    );
  }


  // Generate & update conversation memory

  summarizeMessages(
    previousSummary: string,
    oldMessages: ChatMessage[]
  ): Observable<OllamaResponse> {

    const conversationText = oldMessages
      .map(message =>
        `${message.role}: ${message.content}`
      )
      .join('\n\n');

    const prompt = `
Update the running summary of a conversation.

PREVIOUS SUMMARY:
${previousSummary || 'No previous summary.'}

NEW CONVERSATION MESSAGES:
${conversationText}

Instructions:
- Preserve important facts about the user.
- Preserve names, preferences, goals and decisions.
- Preserve useful technical context.
- Preserve unresolved questions.
- Combine the previous summary with new information.
- Do not invent information.
- Remove unnecessary repetition.
- Keep the summary concise, ideally under 200 words.
- Return only the updated summary.
`;

    return this.http.post<OllamaResponse>(
      this.apiUrl,
      {
        model: 'llama3.2:latest',
        messages: [
          {
            role: 'system',
            content: 'You are a conversation memory summarizer.'
          },
          {
            role: 'user',
            content: prompt
          }
        ],
        stream: false
      }
    );
  }
}
