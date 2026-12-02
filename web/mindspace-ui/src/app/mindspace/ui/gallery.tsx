import * as React from 'react';
import { useUiDensity, setUiDensity } from './preferences';
import { ArrowUpRight, Plus, Palette, Settings2 } from 'lucide-react';
import {
  Surface,
  Button,
  Badge,
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
  Input,
  Textarea,
  Label,
  Skeleton,
  Alert,
  Separator,
  Checkbox,
  Switch,
  Tabs,
  TabsList,
  TabsTrigger,
  TabsContent,
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
  Dialog,
  DialogTrigger,
  DialogContent,
  DialogTitle,
  DialogDescription,
  Popover,
  PopoverTrigger,
  PopoverContent,
  TooltipProvider,
  Tooltip,
  TooltipTrigger,
  TooltipContent,
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  PageHeader,
  MetricCard,
  EmptyState,
  Field,
} from './index';

/** No vault is opened, queried or mutated by this public design-system gallery. */
export function ComponentGallery() {
  const [scheme, setScheme] = React.useState<'light' | 'dark'>('light');
  const density = useUiDensity();
  const [saved, setSaved] = React.useState(false);
  const [country, setCountry] = React.useState('india');
  const [notice, setNotice] = React.useState('');
  const notify = () => setNotice('Preview only — no vault data was changed.');
  React.useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(''), 4500);
    return () => clearTimeout(timer);
  }, [notice]);
  return (
    <Surface scheme={scheme} density={density} className="ms-gallery-surface">
      <TooltipProvider delayDuration={200}>
      <main className="ms-gallery ms-stack ms:relative">
          <PageHeader
            title="Made for your everyday."
            description="Mindspace components · clean foundations, expressive apps, focused workspaces"
            actions={
              <>
                <Label>
                  <Switch
                    aria-label="Dark theme"
                    checked={scheme === 'dark'}
                    onCheckedChange={(v) => setScheme(v ? 'dark' : 'light')}
                  />
                  Dark
                </Label>
                <Label>
                  <Switch
                    aria-label="Compact density"
                    checked={density === 'compact'}
                    onCheckedChange={(v) => setUiDensity(v ? 'compact' : 'comfortable')}
                  />
                  Compact
                </Label>
              </>
            }
          />
          <div className="ms-row">
            <Badge>Open source</Badge>
            <Badge tone="good">React + shadcn/ui</Badge>
            <span className="ms-muted">Interactive gallery · no account required</span>
          </div>
          <div className="ms-grid" aria-label="Example metrics">
            <MetricCard title="Destinations" value="80" description="Example travel dashboard" />
            <MetricCard
              title="Weekly sessions"
              value="4 / 5"
              description="Example fitness progress"
              tone="good"
            />
            <MetricCard
              title="Budget remaining"
              value="₹12,400"
              description="Example expense summary"
              tone="warn"
            />
          </div>
          <Tabs defaultValue="components">
            <TabsList aria-label="Gallery sections">
              <TabsTrigger value="components">Components</TabsTrigger>
              <TabsTrigger value="workspace">Workspace</TabsTrigger>
              <TabsTrigger value="states">States</TabsTrigger>
            </TabsList>
            <TabsContent value="components" className="ms-stack">
              <Card>
                <CardHeader>
                  <CardTitle>Small pieces, one language</CardTitle>
                  <CardDescription>
                    Consistent controls with keyboard support and clear interaction states.
                  </CardDescription>
                </CardHeader>
                <CardContent className="ms-stack">
                  <div className="ms-row">
                    <Button onClick={notify}>
                      <Plus size={16} />
                      Create new
                    </Button>
                    <Button variant="secondary" onClick={notify}>
                      Secondary
                    </Button>
                    <Button variant="outline" onClick={notify}>
                      Outline
                    </Button>
                    <Button variant="ghost" onClick={notify}>
                      Ghost
                    </Button>
                    <Button variant="destructive" onClick={notify}>
                      Delete example
                    </Button>
                    <Button disabled>Unavailable</Button>
                  </div>
                  <Separator />
                  <div className="ms-row">
                    <Badge>Planning</Badge>
                    <Badge tone="good">Ready</Badge>
                    <Badge tone="warn">Needs attention</Badge>
                    <Badge tone="bad">Overdue</Badge>
                  </div>
                </CardContent>
              </Card>
              <div className="ms-grid">
                <Card>
                  <CardHeader>
                    <CardTitle>Thoughtful forms</CardTitle>
                    <CardDescription>
                      Clear labels, comfortable fields, explicit actions.
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="ms-stack">
                    <Field label="Trip name" id="gallery-trip">
                      <Input id="gallery-trip" placeholder="A week in the mountains" />
                    </Field>
                    <Field label="Country" id="gallery-country">
                      <Select value={country} onValueChange={setCountry}>
                        <SelectTrigger id="gallery-country">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="india">India</SelectItem>
                          <SelectItem value="japan">Japan</SelectItem>
                          <SelectItem value="italy">Italy</SelectItem>
                        </SelectContent>
                      </Select>
                    </Field>
                    <Field label="Notes" id="gallery-notes">
                      <Textarea
                        id="gallery-notes"
                        placeholder="Leave room for something unexpected…"
                      />
                    </Field>
                    <Label>
                      <Checkbox
                        checked={saved}
                        onCheckedChange={(v) => setSaved(v === true)}
                        aria-label="Save to shortlist"
                      />
                      Save to shortlist
                    </Label>
                    <Button onClick={notify}>Save example</Button>
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader>
                    <CardTitle>Details when you need them</CardTitle>
                    <CardDescription>
                      Dialogs, menus, sheets and contextual help share the active theme.
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="ms-stack">
                    <Dialog>
                      <DialogTrigger asChild>
                        <Button variant="outline">Open details</Button>
                      </DialogTrigger>
                      <DialogContent>
                        <DialogTitle>A little room to plan</DialogTitle>
                        <DialogDescription className="ms-muted">
                          This dialog belongs to the current theme. Escape closes it and restores
                          focus.
                        </DialogDescription>
                        <div className="ms-stack" style={{ marginTop: 20 }}>
                          <Field label="Destination" id="dialog-destination">
                            <Input id="dialog-destination" placeholder="Choose somewhere" />
                          </Field>
                          <Button onClick={notify}>Preview action</Button>
                        </div>
                      </DialogContent>
                    </Dialog>
                    <Dialog>
                      <DialogTrigger asChild>
                        <Button variant="outline">Open sidebar sheet</Button>
                      </DialogTrigger>
                      <DialogContent sheet>
                        <DialogTitle>Your workspace</DialogTitle>
                        <DialogDescription className="ms-muted">
                          A responsive panel for navigation or record details.
                        </DialogDescription>
                      </DialogContent>
                    </Dialog>
                    <Popover>
                      <PopoverTrigger asChild>
                        <Button variant="outline">
                          <Palette size={16} />
                          Appearance
                        </Button>
                      </PopoverTrigger>
                      <PopoverContent>
                        <p className="ms-muted">
                          Shared semantic tokens keep every component in harmony.
                        </p>
                      </PopoverContent>
                    </Popover>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="outline">
                          <Settings2 size={16} />
                          Actions
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent>
                        <DropdownMenuItem onSelect={notify}>Duplicate example</DropdownMenuItem>
                        <DropdownMenuItem disabled>Delete unavailable</DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button variant="ghost">Hover or focus for help</Button>
                      </TooltipTrigger>
                      <TooltipContent>Accessible contextual help</TooltipContent>
                    </Tooltip>
                  </CardContent>
                </Card>
              </div>
            </TabsContent>
            <TabsContent value="workspace">
              <Card>
                <CardHeader>
                  <CardTitle>Room to focus</CardTitle>
                  <CardDescription>
                    Dense content stays readable. Compact mode reduces spacing on desktop without
                    shrinking mobile touch controls.
                  </CardDescription>
                </CardHeader>
                <CardContent className="ms-stack">
                  <div className="ms-grid">
                    <Field label="Search records" id="gallery-search">
                      <Input id="gallery-search" placeholder="Search your workspace" />
                    </Field>
                    <Field label="Selected record" id="gallery-record">
                      <Input id="gallery-record" value="Morning session" readOnly />
                    </Field>
                  </div>
                  <EmptyState
                    title="Build from shared components"
                    description="The same cards, fields and controls can compose a trip planner, fitness app or expense tracker."
                    action={
                      <Button onClick={notify}>
                        Explore possibilities
                        <ArrowUpRight size={16} />
                      </Button>
                    }
                  />
                </CardContent>
              </Card>
            </TabsContent>
            <TabsContent value="states">
              <div className="ms-grid">
                <Card>
                  <CardHeader>
                    <CardTitle>Loading</CardTitle>
                  </CardHeader>
                  <CardContent className="ms-stack">
                    <Skeleton style={{ height: 120 }} />
                    <Skeleton style={{ width: '65%' }} />
                    <Skeleton style={{ width: '40%' }} />
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader>
                    <CardTitle>Helpful recovery</CardTitle>
                  </CardHeader>
                  <CardContent className="ms-stack">
                    <Alert>
                      Your draft is preserved. Review the latest changes before saving again.
                    </Alert>
                    <Field
                      label="Required title"
                      id="gallery-invalid"
                      error="Enter a title to continue."
                    >
                      <Input
                        id="gallery-invalid"
                        aria-invalid="true"
                        aria-describedby="gallery-invalid-error"
                      />
                    </Field>
                    <Button variant="outline" onClick={notify}>
                      Try again
                    </Button>
                  </CardContent>
                </Card>
              </div>
            </TabsContent>
          </Tabs>
          <p className="ms-muted">
            Gallery values are illustrative. Your notes, canvases and existing records are
            unchanged.
          </p>
        </main>
        {notice && (
          <Alert className="ms-toast" role="status">
            <div className="ms-row">
              {notice}
              <Button variant="ghost" onClick={() => setNotice('')}>
                Dismiss
              </Button>
            </div>
          </Alert>
        )}
      </TooltipProvider>
    </Surface>
  );
}
