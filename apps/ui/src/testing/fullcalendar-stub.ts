import {
  AfterViewInit,
  Component,
  ElementRef,
  Input,
  NgModule,
  OnChanges,
  ViewChild,
} from '@angular/core';
import type {CalendarOptions, DatesSetInfo, EventInput} from '@fullcalendar/angular';

@Component({
  // The stub mirrors FullCalendar's selector so the real component template is exercised.
  // eslint-disable-next-line @angular-eslint/component-selector
  selector: 'full-calendar',
  standalone: true,
  template: '<div #eventsHost></div>',
})
class FullCalendarStubComponent implements AfterViewInit, OnChanges {
  @Input() options: CalendarOptions = {};
  @ViewChild('eventsHost', {static: true}) private eventsHost!: ElementRef<HTMLDivElement>;

  private currentStart = new Date();
  private viewType = 'timeGridWeek';

  ngAfterViewInit(): void {
    const initialDate = this.options.initialDate;
    this.currentStart = initialDate instanceof Date
      ? initialDate
      : typeof initialDate === 'string' || typeof initialDate === 'number'
        ? new Date(initialDate)
        : new Date();
    this.viewType = String(this.options.initialView ?? 'timeGridWeek');
    this.renderEvents();
    this.emitDatesSet();
  }

  ngOnChanges(): void {
    this.renderEvents();
  }

  getApi() {
    return {
      getDate: () => this.currentStart,
      changeView: (view: string) => {
        this.viewType = view;
        this.emitDatesSet();
      },
      prev: () => this.shift(-1),
      next: () => this.shift(1),
      today: () => {
        this.currentStart = new Date();
        this.emitDatesSet();
      },
    };
  }

  private shift(direction: 1 | -1): void {
    const next = new Date(this.currentStart);
    if (this.viewType === 'dayGridMonth') {
      next.setUTCMonth(next.getUTCMonth() + direction);
    } else {
      next.setUTCDate(next.getUTCDate() + direction * (this.viewType === 'timeGridDay' ? 1 : 7));
    }
    this.currentStart = next;
    this.emitDatesSet();
  }

  private emitDatesSet(): void {
    const callback = this.options.datesSet as ((info: DatesSetInfo) => void) | undefined;
    callback?.({view: {type: this.viewType, currentStart: this.currentStart}} as DatesSetInfo);
  }

  private renderEvents(): void {
    const host = this.eventsHost?.nativeElement;
    if (!host) {
      return;
    }
    host.replaceChildren();
    const events = (this.options.events ?? []) as EventInput[];
    for (const event of events) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'bs-event';
      const extendedProps = event.extendedProps ?? {};
      const eventContent = this.options.eventContent;
      const rendered = typeof eventContent === 'function'
        ? eventContent({event: {extendedProps}} as never)
        : undefined;
      if (rendered && typeof rendered === 'object' && 'domNodes' in rendered) {
        button.append(...rendered.domNodes);
      } else {
        button.textContent = event.title ?? '';
      }
      button.addEventListener('click', (jsEvent) => {
        this.options.eventClick?.({
          event: {id: event.id ?? '', extendedProps},
          jsEvent,
        } as never);
      });
      host.append(button);
    }
    if (events.length === 0 && this.options.noEventsContent) {
      const empty = document.createElement('p');
      empty.textContent = String(this.options.noEventsContent);
      host.append(empty);
    }
  }
}

@NgModule({imports: [FullCalendarStubComponent], exports: [FullCalendarStubComponent]})
export class FullCalendarModule {}

export {FullCalendarStubComponent as FullCalendarComponent};
