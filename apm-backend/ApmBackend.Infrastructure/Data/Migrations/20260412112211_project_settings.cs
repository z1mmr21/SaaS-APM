using Microsoft.EntityFrameworkCore.Migrations;
using Npgsql.EntityFrameworkCore.PostgreSQL.Metadata;

#nullable disable

namespace ApmBackend.Infrastructure.Data.Migrations
{
    /// <inheritdoc />
    public partial class project_settings : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "project_settings",
                columns: table => new
                {
                    id = table.Column<int>(type: "integer", nullable: false)
                        .Annotation("Npgsql:ValueGenerationStrategy", NpgsqlValueGenerationStrategy.IdentityByDefaultColumn),
                    project_id = table.Column<int>(type: "integer", nullable: false),
                    min_role_for_shell = table.Column<string>(type: "character varying(20)", maxLength: 20, nullable: false),
                    min_role_for_service_control = table.Column<string>(type: "character varying(20)", maxLength: 20, nullable: false),
                    min_role_for_file_delete = table.Column<string>(type: "character varying(20)", maxLength: 20, nullable: false),
                    min_role_for_kill_process = table.Column<string>(type: "character varying(20)", maxLength: 20, nullable: false),
                    min_role_for_remote_desktop_input = table.Column<string>(type: "character varying(20)", maxLength: 20, nullable: false),
                    min_role_for_agent_config = table.Column<string>(type: "character varying(20)", maxLength: 20, nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_project_settings", x => x.id);
                    table.ForeignKey(
                        name: "FK_project_settings_projects_project_id",
                        column: x => x.project_id,
                        principalTable: "projects",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "IX_project_settings_project_id",
                table: "project_settings",
                column: "project_id",
                unique: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "project_settings");
        }
    }
}
