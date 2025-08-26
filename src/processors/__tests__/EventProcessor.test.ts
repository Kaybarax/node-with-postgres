import { EventProcessor, DefaultEventProcessorRegistry } from '../EventProcessor';
import { QueuedEvent } from '../../types/models';

// Mock implementation for testing
class MockEventProcessor extends EventProcessor {
  private eventTypes: string[];
  private name: string;
  public processCallCount = 0;
  public lastProcessedEvent: QueuedEvent | null = null;

  constructor(name: string, eventTypes: string[]) {
    super();
    this.name = name;
    this.eventTypes = eventTypes;
  }

  async process(event: QueuedEvent): Promise<void> {
    this.processCallCount++;
    this.lastProcessedEvent = event;
    
    // Simulate processing logic
    if (event.event_type === 'error_event') {
      throw new Error('Processing failed');
    }
  }

  canHandle(eventType: string): boolean {
    return this.eventTypes.includes(eventType);
  }

  getName(): string {
    return this.name;
  }
}

describe('EventProcessor', () => {
  let mockEvent: QueuedEvent;

  beforeEach(() => {
    mockEvent = {
      id: 'event-1',
      event_type: 'payment_received',
      payload: { invoice_id: 'inv-1', amount_cents: 1000 },
      status: 'pending',
      attempts: 0,
      max_attempts: 3,
      created_at: new Date(),
      updated_at: new Date()
    };
  });

  describe('MockEventProcessor', () => {
    it('should process events correctly', async () => {
      const processor = new MockEventProcessor('test-processor', ['payment_received']);
      
      await processor.process(mockEvent);
      
      expect(processor.processCallCount).toBe(1);
      expect(processor.lastProcessedEvent).toBe(mockEvent);
    });

    it('should handle events it can process', () => {
      const processor = new MockEventProcessor('test-processor', ['payment_received', 'payment_refunded']);
      
      expect(processor.canHandle('payment_received')).toBe(true);
      expect(processor.canHandle('payment_refunded')).toBe(true);
      expect(processor.canHandle('unknown_event')).toBe(false);
    });

    it('should return correct name', () => {
      const processor = new MockEventProcessor('test-processor', ['payment_received']);
      
      expect(processor.getName()).toBe('test-processor');
    });

    it('should throw error when processing fails', async () => {
      const processor = new MockEventProcessor('test-processor', ['error_event']);
      const errorEvent = { ...mockEvent, event_type: 'error_event' };
      
      await expect(processor.process(errorEvent)).rejects.toThrow('Processing failed');
    });
  });
});

describe('DefaultEventProcessorRegistry', () => {
  let registry: DefaultEventProcessorRegistry;
  let processor1: MockEventProcessor;
  let processor2: MockEventProcessor;

  beforeEach(() => {
    registry = new DefaultEventProcessorRegistry();
    processor1 = new MockEventProcessor('processor-1', ['payment_received']);
    processor2 = new MockEventProcessor('processor-2', ['payment_refunded', 'invoice_updated']);
  });

  describe('register', () => {
    it('should register a processor', () => {
      registry.register(processor1);
      
      expect(registry.getAllProcessors()).toContain(processor1);
    });

    it('should not register the same processor twice', () => {
      registry.register(processor1);
      registry.register(processor1);
      
      expect(registry.getAllProcessors()).toHaveLength(1);
      expect(registry.getAllProcessors()[0]).toBe(processor1);
    });

    it('should register multiple different processors', () => {
      registry.register(processor1);
      registry.register(processor2);
      
      expect(registry.getAllProcessors()).toHaveLength(2);
      expect(registry.getAllProcessors()).toContain(processor1);
      expect(registry.getAllProcessors()).toContain(processor2);
    });
  });

  describe('findProcessor', () => {
    beforeEach(() => {
      registry.register(processor1);
      registry.register(processor2);
    });

    it('should find processor for handled event type', () => {
      const found = registry.findProcessor('payment_received');
      
      expect(found).toBe(processor1);
    });

    it('should find correct processor when multiple processors exist', () => {
      const found = registry.findProcessor('payment_refunded');
      
      expect(found).toBe(processor2);
    });

    it('should return null for unhandled event type', () => {
      const found = registry.findProcessor('unknown_event');
      
      expect(found).toBeNull();
    });

    it('should return first matching processor if multiple can handle same event', () => {
      const processor3 = new MockEventProcessor('processor-3', ['payment_received']);
      registry.register(processor3);
      
      const found = registry.findProcessor('payment_received');
      
      expect(found).toBe(processor1); // First registered processor
    });
  });

  describe('getAllProcessors', () => {
    it('should return empty array when no processors registered', () => {
      expect(registry.getAllProcessors()).toEqual([]);
    });

    it('should return all registered processors', () => {
      registry.register(processor1);
      registry.register(processor2);
      
      const processors = registry.getAllProcessors();
      
      expect(processors).toHaveLength(2);
      expect(processors).toContain(processor1);
      expect(processors).toContain(processor2);
    });

    it('should return a copy of the processors array', () => {
      registry.register(processor1);
      
      const processors = registry.getAllProcessors();
      processors.push(processor2);
      
      expect(registry.getAllProcessors()).toHaveLength(1);
    });
  });

  describe('unregister', () => {
    beforeEach(() => {
      registry.register(processor1);
      registry.register(processor2);
    });

    it('should unregister a processor', () => {
      registry.unregister(processor1);
      
      expect(registry.getAllProcessors()).toHaveLength(1);
      expect(registry.getAllProcessors()).not.toContain(processor1);
      expect(registry.getAllProcessors()).toContain(processor2);
    });

    it('should handle unregistering non-existent processor gracefully', () => {
      const processor3 = new MockEventProcessor('processor-3', ['test']);
      
      expect(() => registry.unregister(processor3)).not.toThrow();
      expect(registry.getAllProcessors()).toHaveLength(2);
    });

    it('should handle unregistering from empty registry gracefully', () => {
      const emptyRegistry = new DefaultEventProcessorRegistry();
      
      expect(() => emptyRegistry.unregister(processor1)).not.toThrow();
      expect(emptyRegistry.getAllProcessors()).toHaveLength(0);
    });
  });
});