import type { DiaryEntry } from "../types/aaj";
/** Memory only: never persist the server's private diary corpus on the device. */
export class DiarySnapshot {
  private rows: DiaryEntry[] | null = null;
  private serial = 0;
  revision = 0;
  startRefresh() { return ++this.serial; }
  isCurrent(ticket:number) { return ticket === this.serial; }
  accept(ticket:number, revision:number, rows:DiaryEntry[]) {
    if (!this.isCurrent(ticket) || revision !== this.revision) return false;
    this.rows=rows; return true;
  }
  confirm(result:DiaryEntry|{removedId:string}) {
    this.revision++;
    const id="removedId" in result?result.removedId:result.id;
    const kept=(this.rows??[]).filter(e=>e.id!==id);
    this.rows="removedId" in result?kept:[result,...kept];
  }
  hideClient(id:string) {
    this.revision++;
    this.rows=(this.rows??[]).filter(e=>e.client_id!==id);
  }
  hideSamples() { this.serial++;this.revision++;this.rows=(this.rows??[]).filter(e=>!e.is_sample); }
  reset(){this.serial++;this.revision++;this.rows=null;}
  visible(local:DiaryEntry[],clear:boolean,examples:()=>DiaryEntry[]) {
    const remote=this.rows??(!local.length && !clear?examples():[]);
    const pendingClients=new Set(local.map(e=>e.client_id).filter(Boolean));
    return [...local,...remote.filter(e=>(!clear || !e.is_sample) && (!e.client_id || !pendingClients.has(e.client_id)))];
  }
}
