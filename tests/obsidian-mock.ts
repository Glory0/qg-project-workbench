export class TFile {
  path: string;
  basename: string;
  extension = "md";

  constructor(path: string) {
    this.path = path;
    this.basename = path.split("/").pop()!.replace(/\.md$/, "");
  }
}

export class App {}
