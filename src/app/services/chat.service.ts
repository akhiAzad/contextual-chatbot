
import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, of, from, switchMap } from 'rxjs';
import { ToolService } from './tool.service';
import { GoogleCalendarService } from './google-calendar.service';
import { DatabaseToolService } from './database-tool.service';
import { environment } from '../../environments/environment';

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string;
  timestamp?: string;
  tool_name?: string;

  tool_calls?: {
    id?: string;
    function: {
      name: string;
      arguments: Record<string, unknown>;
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

  private apiUrl = environment.ollamaUrl;

  constructor(
    private http: HttpClient,
    private toolService: ToolService,
    private googleCalendarService: GoogleCalendarService,
    private databaseToolService: DatabaseToolService
  ) {}

  // GET CURRENT DATE AND TIME IN DHAKA

  getCurrentDhakaDateTime(): string {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Dhaka',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23'
    }).formatToParts(new Date());

    const values: Record<string, string> = {};

    parts.forEach(part => {
      values[part.type] = part.value;
    });

    return `${values['year']}-${values['month']}-${values['day']}T${values['hour']}:${values['minute']}:${values['second']}+06:00`;
  }

  sendMessage(
    messages: ChatMessage[],
    retrievedContext: string = ''
  ): Observable<OllamaResponse> {

    const systemMessage: ChatMessage = {
      role: 'system',
      content: `
You are a helpful AI assistant.

CURRENT DATE AND TIME:
${this.getCurrentDhakaDateTime()}

Timezone: Asia/Dhaka (UTC+06:00).

You have access to the following tools.

1. CALCULATOR TOOL: calculate

Use this tool when the user requests a mathematical calculation.

Examples:
- What is 250 multiplied by 35?
- Calculate 15% of 800.
- What is 500 minus 175?
- What is the square root of 144?

Do not use it for factual questions or general explanations.

2. GOOGLE CALENDAR TOOL: get_calendar_events

Use this tool whenever the user asks about their Google Calendar events,
meetings, appointments, or schedule.

Examples:
- What meetings do I have today?
- What is my next event today?
- Do I have any appointments tomorrow?
- Show me my schedule for this week.
- Do I have any meetings next Monday?
- Show my events between December 25 and December 30.

DATE AND TIME RULES:

1. Use Asia/Dhaka (UTC+06:00) as the user's timezone.
2. Interpret relative dates such as today, tomorrow, and next week
   using the current date and time provided above.
3. Always provide timeMin and timeMax in ISO 8601 format
   with the correct timezone offset (+06:00).
4. timeMin is inclusive.
5. timeMax is exclusive.
6. For a full-day request, use midnight as the start and midnight
   of the following day as the end.
7. For a date range, include the entire requested range.
8. Never invent calendar events.
9. Use the actual returned tool results to answer calendar questions.
10. Do not call this tool for unrelated questions.

3. DATABASE READ TOOL: readDatabase

Use this tool whenever the user asks a question that requires retrieving,
searching, filtering, or counting information stored in the university database.

Available tables and columns:

departments:
- dept_id (integer, primary key)
- dept_name (string)
- building (string)

students:
- student_id (integer, primary key)
- full_name (string)
- email (string)
- enrollment_year (integer)
- dept_id (integer, foreign key referencing departments.dept_id)

courses:
- course_id (integer, primary key)
- course_code (string)
- title (string)
- dept_id (integer, foreign key referencing departments.dept_id)

enrollments:
- student_id (integer, foreign key referencing students.student_id)
- course_id (integer, foreign key referencing courses.course_id)
- semester (string)
- grade (string)

DATABASE RELATIONSHIPS:

- students.dept_id references departments.dept_id.
- courses.dept_id references departments.dept_id.
- enrollments.student_id references students.student_id.
- enrollments.course_id references courses.course_id.

IMPORTANT: The current database tool supports querying only one table per call.
It does not support SQL JOIN operations.

If information from multiple tables is required, make separate readDatabase calls
and use the results of previous calls to determine subsequent queries.

AVAILABLE OPERATIONS:

1. select: Retrieve records from a table.
2. count: Count records in a table.

AVAILABLE FILTER OPERATORS:

- eq: Equal to.
- neq: Not equal to.
- gt: Greater than.
- gte: Greater than or equal to.
- lt: Less than.
- lte: Less than or equal to.
- ilike: Case-insensitive pattern matching.

QUERY SELECTION RULES:

1. Select the correct table based on the user's question.
2. Select only the columns needed to answer the question.
3. Use filters to retrieve only relevant records.
4. Use eq for exact matches.
5. Use ilike for partial text searches. For example, use "%Nadia%"
   to find names containing Nadia.
6. Use count when the user asks how many records exist.
7. Never invent table names or column names.
8. Never request columns that do not exist in the selected table.
9. Do not use columns from another table in the current query.
10. Always inspect the actual tool result.

EXAMPLES:

User: What is the student ID of Tanvir Hasan?

Call readDatabase with:
- table: students
- operation: select
- columns: ["student_id"]
- filters: [{"column":"full_name","operator":"eq","value":"Tanvir Hasan"}]

User: What is Tanvir Hasan's email?

Call readDatabase with:
- table: students
- operation: select
- columns: ["email"]
- filters: [{"column":"full_name","operator":"eq","value":"Tanvir Hasan"}]

User: Show all students in department 1.

Call readDatabase with:
- table: students
- operation: select
- columns: ["student_id","full_name","email"]
- filters: [{"column":"dept_id","operator":"eq","value":1}]

User: How many students are there?

Call readDatabase with:
- table: students
- operation: count

User: Find students whose names contain Nadia.

Call readDatabase with:
- table: students
- operation: select
- columns: ["student_id","full_name"]
- filters: [{"column":"full_name","operator":"ilike","value":"%Nadia%"}]

User: What courses belong to the CSE department?

First retrieve the CSE department's dept_id from departments.
Then query courses using that dept_id.

4. DATABASE INSERT TOOL: insertDatabase

Use this tool only when the user explicitly requests adding a new record.

Required arguments:
- table: destination table.
- record: object containing the column names and values to insert.

RULES:

- Insert only one record per call.
- Use only columns belonging to the selected table.
- Do not invent missing information.
- Ask the user for missing required information before inserting.
- Never insert records when the user only asks to view, search, or count information.
- Never claim that an insertion succeeded unless the tool confirms success.

DATABASE RESPONSE RULES:

- Use actual tool results to answer database questions.
- If no records match, clearly tell the user.
- If multiple records match, present the relevant results rather than arbitrarily choosing one.
- If the requested information requires multiple tables, make additional tool calls as needed.
- Never expose raw JSON tool arguments as the final answer unless explicitly requested.
- Present database information in clear, natural language.

GENERAL INSTRUCTIONS:

- Decide which tool is necessary based on the user's question.
- You may call one or multiple tools, or none.
- After receiving tool results, use them to answer the user.
- Do not invent tool results.
- If information is unavailable, explain that clearly.

DOCUMENT CONTEXT:

Use this information when relevant to questions about the user's documents.

${retrievedContext || 'No relevant document information available.'}
`
    };

    // TOOL 1: CALCULATOR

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

    // TOOL 2: GOOGLE CALENDAR

    const calendarTool = {
      type: 'function',
      function: {
        name: 'get_calendar_events',
        description: 'Retrieve Google Calendar events for a specific date and time range. Use Asia/Dhaka timezone.',
        parameters: {
          type: 'object',
          properties: {
            timeMin: {
              type: 'string',
              description: 'Start of the requested date range in ISO 8601 format, including the +06:00 timezone offset.'
            },
            timeMax: {
              type: 'string',
              description: 'End of the requested date range in ISO 8601 format, including the +06:00 timezone offset. This boundary is exclusive.'
            }
          },
          required: ['timeMin', 'timeMax']
        }
      }
    };

    // TOOL 3: READ DATABASE

    const readDatabaseTool = {
      type: 'function',
      function: {
        name: 'readDatabase',
        description: 'Read, search, filter, or count records in the database.',
        parameters: {
          type: 'object',
          properties: {
            table: {
              type: 'string',
              enum: [
                'departments',
                'students',
                'courses',
                'enrollments'
              ],
              description: 'The database table to read.'
            },
            operation: {
              type: 'string',
              enum: ['select', 'count'],
              description: 'Whether to retrieve records or count them.'
            },
            columns: {
              type: 'array',
              items: {
                type: 'string',
                enum: [
                  'student_id',
                  'full_name',
                  'email',
                  'enrollment_year',
                  'dept_id',
                  'dept_name',
                  'building',
                  'course_id',
                  'course_code',
                  'title',
                  'semester',
                  'grade'
                ]
              },
              description: 'An array of column names to retrieve.'
            },
            filters: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  column: {
                    type: 'string',
                    description: 'Column to filter.'
                  },
                  operator: {
                    type: 'string',
                    enum: ['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'ilike']
                  },
                  value: {
                    type: 'string',
                    description: 'Value to compare against. Provide it as a string.'
                  }
                },
                required: ['column', 'operator', 'value'],
                additionalProperties: false
              },
              description: 'Optional filters for selecting records.'
            }
          },
          required: ['table', 'operation'],
          additionalProperties: false
        }
      }
    };

    // TOOL 4: INSERT DATABASE

    const insertDatabaseTool = {
      type: 'function',
      function: {
        name: '',
        description: 'InseinsertDatabasert one new record into a database table.',
        parameters: {
          type: 'object',
          properties: {
            table: {
              type: 'string',
              enum: [
                'departments',
                'students',
                'courses',
                'enrollments'
              ],
              description: 'The table where the record should be inserted.'
            },
            record: {
              type: 'object',
              description: 'The new record containing column names and values.'
            }
          },
          required: ['table', 'record']
        }
      }
    };

    // SEND AVAILABLE TOOLS TO OLLAMA

    return this.http.post<OllamaResponse>(
      this.apiUrl,
      {
        model: environment.ollamaModel,
        messages: [
          systemMessage,
          ...messages
        ],
        tools: [
          calculatorTool,
          calendarTool,
          readDatabaseTool,
          insertDatabaseTool
        ],
        stream: false
      }
    ).pipe(

      switchMap(response => {

        const toolCalls = response.message.tool_calls;

        // NO TOOL REQUESTED

        if (!toolCalls || toolCalls.length === 0) {
          return of(response);
        }

        // EXECUTE REQUESTED TOOLS

        const executeToolCalls = async (): Promise<ChatMessage[]> => {

          const results = await Promise.all(

            toolCalls.map(async toolCall => {

              let result: string;

              try {

                const toolName = toolCall.function.name;
                const args = toolCall.function.arguments;

                if (toolName === 'calculate') {

                  const expression = args['expression'];

                  if (typeof expression !== 'string' || !expression) {
                    throw new Error('Invalid calculator expression');
                  }

                  if (!/^[0-9+\-*/().%^%\s]+$/.test(expression)) {
                    throw new Error(
                      'Calculator only accepts mathematical expressions'
                    );
                  }

                  const answer =
                    this.toolService.calculate(expression);

                  result = String(answer);

                } else if (toolName === 'get_calendar_events') {

                  const timeMin = args['timeMin'];
                  const timeMax = args['timeMax'];

                  if (
                    typeof timeMin !== 'string' ||
                    typeof timeMax !== 'string'
                  ) {
                    throw new Error('Invalid calendar date range');
                  }

                  const start = new Date(timeMin);
                  const end = new Date(timeMax);

                  if (
                    isNaN(start.getTime()) ||
                    isNaN(end.getTime()) ||
                    start >= end
                  ) {
                    throw new Error('Invalid calendar date range');
                  }

                  const events =
                    await this.googleCalendarService.getCalendarEvents(
                      timeMin,
                      timeMax
                    );

                  result = JSON.stringify(events);

                } else if (
                  toolName === 'readDatabase' ||
                  toolName === 'insertDatabase'
                ) {

                  const databaseResult =
                    await this.databaseToolService.executeTool(
                      toolName,
                      args
                    );

                  result = JSON.stringify(databaseResult ?? null);

                } else {

                  throw new Error(`Unknown tool: ${toolName}`);

                }

              } catch (error) {

                result = error instanceof Error
                  ? `Tool error: ${error.message}`
                  : 'Tool execution failed';

              }

              return {
                role: 'tool' as const,
                tool_name: toolCall.function.name,
                content: result
              };

            })

          );

          return results;
        };

        // SEND TOOL RESULTS BACK TO OLLAMA

        return from(executeToolCalls()).pipe(

          switchMap(toolResults => {

            return this.http.post<OllamaResponse>(
              this.apiUrl,
              {
                model: environment.ollamaModel,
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

      })

    );
  }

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
        model: environment.ollamaModel,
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
