import { TestBed } from '@angular/core/testing';

import { DatabaseToolService } from './database-tool.service';

describe('DatabaseToolService', () => {
  let service: DatabaseToolService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(DatabaseToolService);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });
});
