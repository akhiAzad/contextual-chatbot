
import { Injectable } from '@angular/core';

@Injectable({
  providedIn: 'root'
})
export class ToolService {

  calculate(expression: string): number {
    expression = expression.replace(/\s+/g, '');

    if (!/^[0-9.+\-*/%^()]+$/.test(expression) &&
        !/^sqrt/.test(expression)) {
      throw new Error('Invalid mathematical expression');
    }

    const tokens = expression.match(/sqrt|(?:\d+\.?\d*|\.\d+)|[()+\-*/%^]/g);

    if (!tokens || tokens.join('') !== expression) {
      throw new Error('Invalid mathematical expression');
    }

    let position = 0;

    // addition and subtraction
    const parseExpression = (): number => {
      let result = parseTerm();

      while (tokens[position] === '+' || tokens[position] === '-') {
        const operator = tokens[position++];
        const next = parseTerm();

        result = operator === '+' ? result + next : result - next;
      }

      return result;
    };

    // multiplication and division
    const parseTerm = (): number => {
      let result = parsePower();

      while (tokens[position] === '*' || tokens[position] === '/') {
        const operator = tokens[position++];
        const next = parsePower();

        if (operator === '/' && next === 0) {
          throw new Error('Cannot divide by zero');
        }

        result = operator === '*' ? result * next : result / next;
      }

      return result;
    };

    // powers
    const parsePower = (): number => {
      let result = parseUnary();

      if (tokens[position] === '^') {
        position++;
        result = Math.pow(result, parsePower());
      }

      return result;
    };

    // positive and negative numbers
    const parseUnary = (): number => {
      if (tokens[position] === '-') {
        position++;
        return -parseUnary();
      }

      if (tokens[position] === '+') {
        position++;
        return parseUnary();
      }

      return parsePrimary();
    };

    // numbers, parentheses, percentages and square roots
    const parsePrimary = (): number => {
      const token = tokens[position++];

      let result: number;

      if (token === '(') {
        result = parseExpression();

        if (tokens[position] !== ')') {
          throw new Error('Missing closing parenthesis');
        }

        position++;

      } else if (token === 'sqrt') {

        if (tokens[position++] !== '(') {
          throw new Error('Invalid square root expression');
        }

        const value = parseExpression();

        if (tokens[position++] !== ')') {
          throw new Error('Missing closing parenthesis');
        }

        result = Math.sqrt(value);

      } else if (token && /^[0-9.]+$/.test(token)) {
        result = Number(token);

      } else {
        throw new Error('Invalid mathematical expression');
      }

      // Handle percentage
      if (tokens[position] === '%') {
        position++;
        result = result / 100;
      }

      return result;
    };

    const result = parseExpression();

    // Make sure the entire expression was processed
    if (position !== tokens.length) {
      throw new Error('Invalid mathematical expression');
    }

    if (!Number.isFinite(result)) {
      throw new Error('Invalid calculation result');
    }

    return result;
  }
}
