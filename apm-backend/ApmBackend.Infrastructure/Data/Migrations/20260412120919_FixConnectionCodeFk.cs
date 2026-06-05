using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace ApmBackend.Infrastructure.Data.Migrations
{
    /// <inheritdoc />
    public partial class FixConnectionCodeFk : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropForeignKey(
                name: "FK_connection_codes_agents_used_by_agent_id",
                table: "connection_codes");

            migrationBuilder.AddForeignKey(
                name: "FK_connection_codes_agents_used_by_agent_id",
                table: "connection_codes",
                column: "used_by_agent_id",
                principalTable: "agents",
                principalColumn: "id",
                onDelete: ReferentialAction.SetNull);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropForeignKey(
                name: "FK_connection_codes_agents_used_by_agent_id",
                table: "connection_codes");

            migrationBuilder.AddForeignKey(
                name: "FK_connection_codes_agents_used_by_agent_id",
                table: "connection_codes",
                column: "used_by_agent_id",
                principalTable: "agents",
                principalColumn: "id");
        }
    }
}
