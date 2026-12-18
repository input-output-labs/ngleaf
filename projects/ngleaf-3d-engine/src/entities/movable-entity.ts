import { AbstractEntity } from './abstract-entity';
import { detourAroundSolids } from './solid-map';

/** A point of a route. `y` is the altitude. Flying vehicles read `land` to decide if the segment ends on the ground. */
export interface RoutePoint {
  x: number;
  y?: number;
  z: number;
  land?: boolean;
}

/**
 * Entity that can move across the map.
 * A route is a list of points. The entity turns to face each segment,
 * then advances at a constant speed. Ground vehicles keep their height.
 * A flying vehicle can take over a segment and trace a bell curve.
 */
export abstract class MovableEntity extends AbstractEntity {
  private path: RoutePoint[] = [];
  private traveling = false;
  private segmentStartX = 0;
  private segmentStartY = 0;
  private segmentStartZ = 0;
  private segmentSpan = 0;
  private segmentElapsed = 0;
  private segmentDuration = 0;

  get isTraveling(): boolean {
    return this.traveling;
  }

  override canMove(): boolean {
    return true;
  }

  /** Flying vehicles pass above solids. Ground movers go around them. */
  avoidsSolids(): boolean {
    return !this.usesFlight();
  }

  getRoute(): readonly RoutePoint[] {
    return this.path;
  }

  override isMoving(): boolean {
    return this.traveling;
  }

  override moveToward(x: number, z: number, land = true): boolean {
    return this.follow([{ x, z, land }]);
  }

  override stopMoving(): void {
    this.halt();
  }

  /**
   * Walks or flies within reach of a portable object.
   * Picks it up immediately when it is already close enough.
   */
  override beginPickup(target: AbstractEntity): 'taken' | 'traveling' | 'impossible' {
    const here = this.getPosition();
    const there = target.getPosition();
    const distance = Math.hypot(there.x - here.x, there.z - here.z);
    const flying = this.usesFlight();
    const reach = flying ? 2 : 1.3;
    if (distance <= reach && (!flying || here.y > 3)) {
      return this.carry(target) ? 'taken' : 'impossible';
    }
    const scale = distance === 0 ? 0 : Math.max(0, (distance - reach) / distance);
    const point = flying
      ? { x: there.x, z: there.z, land: false }
      : { x: here.x + (there.x - here.x) * scale, z: here.z + (there.z - here.z) * scale };
    if (!this.follow([point])) {
      return this.carry(target) ? 'taken' : 'impossible';
    }
    return 'traveling';
  }

  translate(x: number, y: number, z: number): this {
    const position = this.getPosition();
    this.setPosition(position.x + x, position.y + y, position.z + z);
    return this;
  }

  moveTo(x: number, z: number): this {
    const position = this.getPosition();
    this.setPosition(x, position.y, z);
    return this;
  }

  /**
   * Drives through the points in order, starting from the current position.
   * Points closer than 15 cm to the previous one are skipped, unless the altitude changes.
   */
  follow(points: ReadonlyArray<RoutePoint>): boolean {
    const current = this.getPosition();
    const path: RoutePoint[] = [];
    let previous = { x: current.x, y: current.y, z: current.z };
    for (const point of points) {
      if (!Number.isFinite(point.x) || !Number.isFinite(point.z)) {
        continue;
      }
      const altitude = point.y ?? previous.y;
      const flat = Math.hypot(point.x - previous.x, point.z - previous.z);
      const rise = Math.abs(altitude - previous.y);
      const mustFlyDown = this.usesFlight() && point.land !== false && Math.abs(current.y) > 0.4 && path.length === 0;
      if (flat < 0.15 && rise < 0.03 && !mustFlyDown) {
        continue;
      }
      const next = { x: point.x, y: point.y, z: point.z, land: point.land };
      path.push(next);
      previous = { x: next.x, y: altitude, z: next.z };
    }
    if (path.length === 0) {
      return false;
    }
    this.path = this.avoidsSolids() ? detourAroundSolids(this, path) : path;
    this.traveling = true;
    this.beginSegment();
    return true;
  }

  /**
   * Advances the current route. Called once per frame by the viewer.
   * Returns true while the entity is still on the way.
   */
  advance(deltaSeconds: number): boolean {
    if (!this.traveling) {
      return false;
    }
    const time = Math.min(Math.max(deltaSeconds, 0), 0.05);
    this.onTravelTick(time);
    if (this.usesFlight()) {
      return this.advanceFlight(time);
    }
    return this.advanceGround(time);
  }

  private advanceGround(timeBudget: number): boolean {
    let time = timeBudget;
    const speed = Math.max(this.getSpeed(), 0.1);
    let guard = 0;
    while (this.traveling && time > 0.0001 && guard < 8) {
      guard += 1;
      const position = this.getPosition();
      const rotation = this.getRotation();
      const target = this.path[0];
      const dx = target.x - position.x;
      const dy = (target.y ?? position.y) - position.y;
      const dz = target.z - position.z;
      const horizontal = Math.hypot(dx, dz);
      const distance = Math.hypot(horizontal, dy);
      if (distance < 0.05) {
        this.setPosition(target.x, target.y ?? position.y, target.z);
        this.arriveAtWaypoint();
        continue;
      }
      if (horizontal > 0.05) {
        const desired = Math.atan2(dz, -dx);
        const delta = shortestAngle(desired - rotation.y);
        const applied = clamp(delta, -this.getTurnRate() * time, this.getTurnRate() * time);
        this.setRotation(rotation.x, rotation.y + applied, rotation.z);
        if (Math.abs(delta) > 0.35 && Math.abs(delta - applied) > 0.02) {
          return true;
        }
      }
      const step = Math.min(speed * time, distance);
      const ratio = step / distance;
      if (distance - step <= 0.02) {
        this.setPosition(target.x, target.y ?? position.y, target.z);
        this.rollWheels(horizontal);
        this.arriveAtWaypoint();
        time -= distance / speed;
        continue;
      }
      this.setPosition(position.x + dx * ratio, position.y + dy * ratio, position.z + dz * ratio);
      this.rollWheels(horizontal * ratio);
      time -= step / speed;
    }
    return this.traveling;
  }

  protected onDetached(): void {
    this.stopTravel();
  }

  /** Meters per second along the route. */
  protected getSpeed(): number {
    return 3;
  }

  /** Radians per second while lining up with the next segment. */
  protected getTurnRate(): number {
    return 1.5;
  }

  /** Distance just driven, in meters, so wheels can roll. */
  protected rollWheels(_distance: number): void {}

  /** Called when a route finishes or is cleared, so a walk pose can relax. */
  protected onTravelIdle(): void {}

  /** Flying vehicles advance on a clock so the path can rise and fall. */
  protected usesFlight(): boolean {
    return false;
  }

  /** Altitude at the end of a segment that does not land. */
  protected flightHover(): number {
    return 0;
  }

  /** Altitude at the end of a segment that lands. */
  protected flightGround(): number {
    return 0;
  }

  /** Height of the arc above a straight flight. The helicopter uses a tall bell. */
  protected flightArc(span: number): number {
    return span < 1.2 ? 0 : Math.min(14, Math.max(8, span * 0.4));
  }

  /** Extra motion while a route is playing, such as a rotor. */
  protected onTravelTick(_deltaSeconds: number): void {}

  private beginSegment(): void {
    const target = this.path[0];
    if (!target) {
      return;
    }
    const position = this.getPosition();
    this.segmentStartX = position.x;
    this.segmentStartY = position.y;
    this.segmentStartZ = position.z;
    this.segmentSpan = Math.hypot(target.x - position.x, target.z - position.z);
    this.segmentElapsed = 0;
    const endY = target.land === false ? this.flightHover() : this.flightGround();
    const speed = Math.max(this.getSpeed(), 0.1);
    this.segmentDuration = Math.max(this.segmentSpan / speed, Math.abs(endY - position.y) / 3.5, 0.45);
  }

  private advanceFlight(time: number): boolean {
    const target = this.path[0];
    const rotation = this.getRotation();
    if (this.segmentSpan > 0.4 && this.segmentElapsed === 0) {
      const position = this.getPosition();
      const desired = Math.atan2(target.z - position.z, -(target.x - position.x));
      const delta = shortestAngle(desired - rotation.y);
      if (Math.abs(delta) > 0.35) {
        const applied = clamp(delta, -this.getTurnRate() * time, this.getTurnRate() * time);
        this.setRotation(rotation.x, rotation.y + applied, rotation.z);
        return true;
      }
    }
    this.segmentElapsed += time;
    const duration = Math.max(this.segmentDuration, 0.001);
    const t = Math.min(1, this.segmentElapsed / duration);
    const land = target.land !== false;
    const endY = land ? this.flightGround() : this.flightHover();
    const lift = this.flightArc(this.segmentSpan);
    const y = this.segmentStartY + (endY - this.segmentStartY) * t + Math.sin(Math.PI * t) * lift;
    this.setPosition(
      this.segmentStartX + (target.x - this.segmentStartX) * t,
      y,
      this.segmentStartZ + (target.z - this.segmentStartZ) * t,
    );
    if (this.segmentSpan > 0.4) {
      const face = Math.atan2(target.z - this.segmentStartZ, -(target.x - this.segmentStartX));
      this.setRotation(0, face, 0);
    }
    if (t >= 1) {
      this.setPosition(target.x, endY, target.z);
      this.arriveAtWaypoint();
    }
    return this.traveling;
  }

  private arriveAtWaypoint(): void {
    this.path.shift();
    if (this.path.length === 0) {
      this.traveling = false;
      this.onTravelIdle();
      return;
    }
    this.beginSegment();
  }

  halt(): void {
    this.stopTravel();
  }

  protected onPickedUp(): void {
    this.stopTravel();
  }

  private stopTravel(): void {
    const moving = this.traveling;
    this.path = [];
    this.traveling = false;
    if (moving) {
      this.onTravelIdle();
    }
  }
}

function shortestAngle(radians: number): number {
  const wrapped = radians % (Math.PI * 2);
  if (wrapped > Math.PI) {
    return wrapped - Math.PI * 2;
  }
  if (wrapped < -Math.PI) {
    return wrapped + Math.PI * 2;
  }
  return wrapped;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
